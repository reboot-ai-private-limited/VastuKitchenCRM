import type {
  AiDesignDto,
  GenerateAiDesignBodyDto,
  GenerateAiDesignResultDto,
  SaveAiDesignBodyDto,
  SendAiDesignBodyDto,
} from '@vastu/contracts';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadActor, LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import { leadAiDesignFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ImageGenerator } from './generator.js';
import { buildDesignPrompt } from './prompt.js';
import type { DesignStore, SavedDesign } from './store.js';

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** The wording of the approved `ai_concept_design` template, to show before sending. */
export const designMessage = (first: string, type: string, company: string) =>
  `Hello ${first}, here is a concept design for your ${type} from ${company}.

This is an idea of the look only. It is not to scale, and colours and fittings may differ in the final design.

Reply to this message to tell us what you would like changed.`;

export class DesignStudioService {
  constructor(
    private readonly deps: {
      store: DesignStore;
      storage: StoragePort;
      leads: Pick<LeadsPublicContract, 'getLead'>;
      whatsapp: Pick<WhatsappContract, 'startConversation'>;
      /** The approved picture template; null when not set up. */
      templateId: string | null;
      companyName: () => Promise<string>;
      identity: Pick<IdentityPublicContract, 'getUserSummaries'>;
      productTypes: () => Promise<{ key: string; name: string }[]>;
      /** Null when no key is set. */
      generator: ImageGenerator | null;
      /** Pictures the whole company may generate in 24 hours. */
      dailyLimit: number;
      fetchFn?: typeof fetch;
    },
  ) {}

  /** `getLead` throws when the lead does not exist or is outside what this person may see. */
  private async assertLead(actor: LeadActor, leadId: string): Promise<void> {
    await this.deps.leads.getLead(actor, leadId);
  }

  async generate(
    actor: LeadActor,
    leadId: string,
    input: GenerateAiDesignBodyDto,
  ): Promise<GenerateAiDesignResultDto> {
    await this.assertLead(actor, leadId);
    const { generator, store } = this.deps;
    if (!generator) throw AppError.unavailable('AI design is not set up (no OpenAI or Gemini key).');
    const type = (await this.deps.productTypes()).find((t) => t.key === input.choices.productType);
    if (!type) throw AppError.badRequest('Unknown product type.');

    // Counted before calling, so two people clicking together cannot both slip under the limit.
    const runId = await store.addRun({
      leadId,
      userId: actor.id,
      model: generator.model,
      images: input.count,
    });
    if ((await store.imagesSince(new Date(Date.now() - 86_400_000))) > this.deps.dailyLimit) {
      await store.removeRun(runId);
      throw AppError.conflict('Today’s AI design limit is used up. Try again tomorrow.');
    }

    const prompt = buildDesignPrompt(input.choices, type.name, input.refine);
    const results = await Promise.allSettled(
      Array.from({ length: input.count }, () => generator.generate(prompt, input.references)),
    );
    const images = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (images.length === 0) {
      await store.removeRun(runId);
      throw (results[0] as PromiseRejectedResult).reason;
    }
    if (images.length < input.count) await store.setRunImages(runId, images.length);
    return { images, prompt, model: generator.model };
  }

  /**
   * The API sends the file to storage itself: a browser upload only works from the sites the bucket
   * allows, and the picture is already small.
   */
  async save(actor: LeadActor, leadId: string, input: SaveAiDesignBodyDto): Promise<AiDesignDto> {
    await this.assertLead(actor, leadId);
    const { image, ...record } = input;
    const publicId = await this.upload(leadId, image);
    const saved = await this.deps.store.add({ ...record, publicId, leadId, createdById: actor.id });
    return (await this.toDtos(await this.deps.leads.getLead(actor, leadId), [saved]))[0]!;
  }

  private async upload(leadId: string, image: SaveAiDesignBodyDto['image']): Promise<string> {
    const { storage } = this.deps;
    const ticket = storage.signImageUpload(leadAiDesignFolder(storage.rootFolder, leadId));
    const form = new FormData();
    for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
    form.append('Content-Type', image.mimeType);
    const bytes = new Uint8Array(Buffer.from(image.data, 'base64'));
    form.append(ticket.fileField, new Blob([bytes], { type: image.mimeType }), 'design');
    const res = await (this.deps.fetchFn ?? fetch)(ticket.url, { method: 'POST', body: form }).catch(
      () => null,
    );
    if (!res?.ok || !ticket.publicId)
      throw AppError.unavailable('Could not save the picture. Try again.', res?.status);
    return ticket.publicId;
  }

  async list(actor: LeadActor, leadId: string): Promise<AiDesignDto[]> {
    const lead = await this.deps.leads.getLead(actor, leadId);
    return this.toDtos(lead, await this.deps.store.list(leadId));
  }

  /** The picture goes from the business number, so it shows in the team inbox and follows its rules. */
  async send(actor: LeadActor, leadId: string, id: string, input: SendAiDesignBodyDto): Promise<AiDesignDto> {
    const lead = await this.deps.leads.getLead(actor, leadId);
    const { templateId, store, storage } = this.deps;
    if (!templateId) throw AppError.unavailable('Sending designs on WhatsApp is not set up.');
    const design = await store.find(leadId, id);
    if (!design) throw AppError.notFound('Design not found.');
    if (input.phone && actor.role !== 'ADMIN') {
      throw AppError.forbidden('Only an Admin can send to a different number.');
    }
    const phone = input.phone ?? lead.phone;
    if (!phone) throw AppError.badRequest('This lead has no phone number.');

    const [type, company] = await Promise.all([this.typeName(design.choices.productType), this.deps.companyName()]);
    const sent = await this.deps.whatsapp.startConversation(
      { id: actor.id, role: actor.role, isLead: actor.isLead ?? false },
      {
        phone,
        name: lead.name,
        templateId,
        variables: { 'body.1': firstName(lead.name), 'body.2': type, 'body.3': company },
        // A signed link, good for hours: WhatsApp fetches the picture while sending.
        headerMediaLink: storage.fileUrls(design.publicId, 'IMAGE', { format: 'jpg' }).url,
        clientRequestId: `design-${input.requestId}`.slice(0, 128),
      },
    );
    if (sent.outcome === 'failed') {
      throw AppError.unavailable(sent.errorMessage ?? 'WhatsApp could not send this. Try again.');
    }
    if (sent.outcome === 'uncertain') {
      throw AppError.conflict('WhatsApp has not confirmed this message. Check the chat before sending again.');
    }
    const record = { sentAt: new Date(), sentById: actor.id, sentTo: sent.conversation.customerPhone ?? phone };
    await store.markSent(design.id, record);
    return (await this.toDtos(lead, [{ ...design, ...record }]))[0]!;
  }

  private async typeName(key: string): Promise<string> {
    return (await this.deps.productTypes()).find((t) => t.key === key)?.name ?? 'project';
  }

  async remove(actor: LeadActor, leadId: string, id: string): Promise<void> {
    await this.assertLead(actor, leadId);
    const design = await this.deps.store.find(leadId, id);
    if (!design) throw AppError.notFound('Design not found.');
    if (actor.role !== 'ADMIN' && design.createdById !== actor.id)
      throw AppError.forbidden('Only the person who saved it or an Admin can delete it.');
    await this.deps.storage.deleteAsset(design.publicId);
    await this.deps.store.remove(design.id);
  }

  private async toDtos(lead: { name: string }, designs: SavedDesign[]): Promise<AiDesignDto[]> {
    const users = await this.deps.identity.getUserSummaries([
      ...new Set(designs.flatMap((d) => [d.createdById, ...(d.sentById ? [d.sentById] : [])])),
    ]);
    const nameOf = (id: string | null | undefined) => users.find((u) => u.id === id)?.name ?? null;
    const [types, company] = await Promise.all([this.deps.productTypes(), this.deps.companyName()]);
    return designs.map((d) => {
      const urls = this.deps.storage.fileUrls(d.publicId, 'IMAGE', { format: 'jpg' });
      return {
        id: d.id,
        leadId: d.leadId,
        url: urls.url,
        downloadUrl: urls.downloadUrl,
        choices: d.choices,
        createdById: d.createdById,
        createdByName: nameOf(d.createdById),
        createdAt: d.createdAt.toISOString(),
        sentAt: d.sentAt?.toISOString() ?? null,
        sentByName: nameOf(d.sentById),
        sentTo: d.sentTo ?? null,
        sendable: !!this.deps.templateId,
        message: designMessage(
          firstName(lead.name),
          types.find((t) => t.key === d.choices.productType)?.name ?? 'project',
          company,
        ),
      };
    });
  }
}
