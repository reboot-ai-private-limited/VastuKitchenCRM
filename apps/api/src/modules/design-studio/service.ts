import type {
  AiDesignDto,
  GenerateAiDesignBodyDto,
  GenerateAiDesignResultDto,
  SaveAiDesignBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadActor, LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, leadAiDesignFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ImageGenerator } from './generator.js';
import { buildDesignPrompt } from './prompt.js';
import type { DesignStore, SavedDesign } from './store.js';

export class DesignStudioService {
  constructor(
    private readonly deps: {
      store: DesignStore;
      storage: StoragePort;
      leads: Pick<LeadsPublicContract, 'getLead'>;
      identity: Pick<IdentityPublicContract, 'getUserSummaries'>;
      productTypes: () => Promise<{ key: string; name: string }[]>;
      /** Null when no key is set. */
      generator: ImageGenerator | null;
      /** Pictures the whole company may generate in 24 hours. */
      dailyLimit: number;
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

  async signUpload(actor: LeadActor, leadId: string): Promise<UploadTicketDto> {
    await this.assertLead(actor, leadId);
    const { storage } = this.deps;
    return storage.signImageUpload(leadAiDesignFolder(storage.rootFolder, leadId));
  }

  async save(actor: LeadActor, leadId: string, input: SaveAiDesignBodyDto): Promise<AiDesignDto> {
    await this.assertLead(actor, leadId);
    const folder = leadAiDesignFolder(this.deps.storage.rootFolder, leadId);
    if (!isInFolder(input.publicId, folder))
      throw AppError.badRequest('This picture was not uploaded to this lead.');
    const saved = await this.deps.store.add({ ...input, leadId, createdById: actor.id });
    return (await this.toDtos([saved]))[0]!;
  }

  async list(actor: LeadActor, leadId: string): Promise<AiDesignDto[]> {
    await this.assertLead(actor, leadId);
    return this.toDtos(await this.deps.store.list(leadId));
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

  private async toDtos(designs: SavedDesign[]): Promise<AiDesignDto[]> {
    const users = await this.deps.identity.getUserSummaries([
      ...new Set(designs.map((d) => d.createdById)),
    ]);
    return designs.map((d) => {
      const urls = this.deps.storage.fileUrls(d.publicId, 'IMAGE', { format: 'jpg' });
      return {
        id: d.id,
        leadId: d.leadId,
        url: urls.url,
        downloadUrl: urls.downloadUrl,
        choices: d.choices,
        createdByName: users.find((u) => u.id === d.createdById)?.name ?? null,
        createdAt: d.createdAt.toISOString(),
      };
    });
  }
}
