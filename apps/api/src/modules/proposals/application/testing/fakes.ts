import type { StoragePort } from '@/shared/storage/storage.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { ProposalSeenEvent, ProposalSentEvent } from '@/shared/events/appEvents.js';
import type { ActorRef, LeadInfo, LeadsGatewayPort } from '../../domain/leadsGateway.port.js';
import type { NumberSequencePort } from '../../domain/numberSequence.port.js';
import type { ProposalTemplate } from '@vastu/contracts';
import type {
  NewCustomTemplate,
  ProposalTemplateStorePort,
} from '../../domain/proposalTemplate.store.port.js';
import { TemplateResolver } from '../services/templateResolver.js';
import type {
  NewProposal,
  Proposal,
  ProposalPatch,
  WhatsappSend,
} from '../../domain/proposal.entity.js';
import type { ProposalMessengerPort } from '../../domain/proposalMessenger.port.js';
import type { ProposalEventsPort } from '../../domain/proposalEvents.port.js';
import type {
  ProposalListFilter,
  ProposalRepositoryPort,
  ReminderWindow,
} from '../../domain/proposal.repository.port.js';
import type { CompanyProfile, ProposalSettingsPort } from '../../domain/settings.port.js';
import type { PublicTokenPort } from '../../domain/publicToken.port.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { ProposalAccess, ProposalLinks, ProposalViewBuilder } from '../services/proposalSupport.js';

/** In-memory ports for use-case tests. They honour the same contracts as the Mongo adapters. */

export class FakeProposals implements ProposalRepositoryPort {
  rows: Proposal[] = [];
  lastFilter: ProposalListFilter | undefined;
  private seq = 0;
  async create(p: NewProposal) {
    const created: Proposal = {
      ...p,
      files: p.files ?? [],
      whatsappSends: p.whatsappSends ?? [],
      convertedAt: null,
      id: `p${++this.seq}`,
      createdAt: new Date(),
    };
    this.rows.push(created);
    return created;
  }
  async findById(id: string) {
    return this.rows.find((p) => p.id === id) ?? null;
  }
  async findByToken(token: string) {
    return this.rows.find((p) => p.token === token) ?? null;
  }
  async updateDraft(id: string, patch: ProposalPatch) {
    const p = this.rows.find((x) => x.id === id && x.status === 'DRAFT');
    if (!p) return null;
    Object.assign(p, patch);
    return p;
  }
  async setTypes(id: string, productTypes: string[]) {
    const p = this.rows.find((x) => x.id === id);
    if (!p) return null;
    p.productTypes = productTypes;
    return p;
  }
  async markConverted(leadId: string, at: Date) {
    const latest = this.rows
      .filter((p) => p.leadId === leadId && p.kind === 'FILES' && p.sentAt && p.sentAt <= at)
      .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())[0];
    if (latest && !latest.convertedAt) latest.convertedAt = at;
  }
  async findSentForWin(leadId: string, at: Date) {
    const mine = this.rows.filter((p) => p.leadId === leadId);
    const previous = Math.max(
      0,
      ...mine.map((p) => p.convertedAt?.getTime() ?? 0).filter((t) => t < at.getTime()),
    );
    return mine
      .filter(
        (p) =>
          p.kind === 'FILES' &&
          p.status === 'SENT' &&
          p.sentAt !== null &&
          p.sentAt <= at &&
          p.sentAt.getTime() > previous,
      )
      .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime());
  }

  async markConvertedIds(ids: string[], at: Date) {
    for (const id of ids) {
      const found = this.rows.find((p) => p.id === id);
      if (found) found.convertedAt = at;
    }
  }

  async unmarkConverted(leadId: string) {
    const last = this.rows
      .filter((p) => p.leadId === leadId && p.convertedAt)
      .sort((a, b) => b.convertedAt!.getTime() - a.convertedAt!.getTime())[0];
    if (!last) return;
    const at = last.convertedAt!.getTime();
    for (const p of this.rows)
      if (p.leadId === leadId && p.convertedAt?.getTime() === at) p.convertedAt = null;
  }
  async deleteById(id: string) {
    const i = this.rows.findIndex((x) => x.id === id);
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async markSent(id: string, sentAt: Date, sentById: string) {
    const p = this.rows.find((x) => x.id === id && x.status === 'DRAFT');
    if (!p) return null;
    Object.assign(p, { status: 'SENT', sentAt, sentById });
    return p;
  }
  async recordWhatsappSend(id: string, send: WhatsappSend) {
    const p = this.rows.find((x) => x.id === id);
    if (!p) return null;
    p.whatsappSends.push(send);
    return p;
  }
  async addActiveSeconds(token: string, seconds: number) {
    const p = this.rows.find((x) => x.token === token && x.status === 'SENT' && x.kind === 'BROCHURE');
    if (p?.seenCount) p.activeSeconds = (p.activeSeconds ?? 0) + seconds;
  }
  async recordSeen(token: string, at: Date) {
    const p = this.rows.find((x) => x.token === token && x.status === 'SENT');
    if (!p) return null;
    const first = p.firstSeenAt === null;
    if (first) p.firstSeenAt = at;
    p.lastSeenAt = at;
    p.seenCount++;
    return { proposal: p, first };
  }
  async findUnseenSent(q: ReminderWindow) {
    return this.rows
      .filter(
        (p) =>
          p.status === 'SENT' &&
          p.firstSeenAt === null &&
          p.sentAt! < q.before &&
          p.sentAt! > q.after,
      )
      .slice(0, q.limit);
  }
  async findSeen(q: ReminderWindow) {
    return this.rows
      .filter(
        (p) =>
          p.status === 'SENT' &&
          p.firstSeenAt !== null &&
          p.firstSeenAt < q.before &&
          p.firstSeenAt > q.after,
      )
      .slice(0, q.limit);
  }
  async setFiles(id: string, files: Proposal['files']) {
    const p = this.rows.find((x) => x.id === id);
    if (!p) return null;
    p.files = files;
    return p;
  }
  async findLatestSentByLead(leadId: string, kind?: 'BROCHURE' | 'FILES') {
    return (
      this.rows
        .filter(
          (p) =>
            p.leadId === leadId && p.status === 'SENT' && (kind !== 'FILES' || p.kind === 'FILES'),
        )
        .sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0))[0] ?? null
    );
  }
  async list(filter: ProposalListFilter) {
    this.lastFilter = filter;
    const items = this.rows.filter(
      (p) =>
        (!filter.kind || p.kind === filter.kind) &&
        (!filter.leadId || p.leadId === filter.leadId) &&
        (!filter.createdById || p.createdById === filter.createdById),
    );
    return { items, total: items.length };
  }
}

export class FakeTemplateStore implements ProposalTemplateStorePort {
  rows: ProposalTemplate[] = [];
  private seq = 0;
  async listCustom() {
    return this.rows;
  }
  async findCustom(key: string) {
    return this.rows.find((t) => t.key === key) ?? null;
  }
  async createCustom(t: NewCustomTemplate) {
    const created: ProposalTemplate = { ...t, key: `tpl_${++this.seq}` };
    this.rows.push(created);
    return created;
  }
  async replaceCustom(key: string, t: NewCustomTemplate) {
    const i = this.rows.findIndex((x) => x.key === key);
    if (i < 0) return null;
    this.rows[i] = { ...t, key };
    return this.rows[i]!;
  }
  async deleteCustom(key: string) {
    const i = this.rows.findIndex((x) => x.key === key);
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
}

export class FakeNumbers implements NumberSequencePort {
  private namesakes = new Map<string, number>();
  private customers = new Map<string, { base: string; seq: number }>();
  async nextForCustomer(leadId: string, slug: string) {
    let c = this.customers.get(leadId);
    if (!c) {
      const n = this.namesakes.get(slug) ?? 0;
      this.namesakes.set(slug, n + 1);
      c = { base: n === 0 ? slug : `${slug}-${n}`, seq: 0 };
      this.customers.set(leadId, c);
    }
    c.seq += 1;
    return { ...c };
  }
  private seqs = new Map<string, number>();
  async next(year: number, kind: 'BROCHURE' | 'FILES') {
    const key = `${kind}-${year}`;
    const n = (this.seqs.get(key) ?? 0) + 1;
    this.seqs.set(key, n);
    return n;
  }
}

export class FakeTokens implements PublicTokenPort {
  private n = 0;
  generate() {
    return `token-${++this.n}-xxxxxxxxxxxxxxxx`;
  }
}

/** Mimics the leads contract: a lead is visible to its owner and to ADMIN, otherwise NOT FOUND. */
export class FakeGateway implements LeadsGatewayPort {
  getFinalEstimate: LeadsGatewayPort['getFinalEstimate'] = async () => [];
  leads: Array<LeadInfo & { assignedToId: string | null }> = [
    {
      id: 'lead1',
      name: 'Mrs Rao Devi',
      phone: '9876500001',
      city: 'Siliguri',
      productsOfInterest: ['MODULAR_KITCHEN'],
      assignedToId: 'sales1',
    },
  ];
  sent: Array<{ leadId: string; number: string; by: string }> = [];
  seen: Array<{ leadId: string; number: string }> = [];
  async getLead(actor: ActorRef, leadId: string) {
    const lead = this.leads.find((l) => l.id === leadId);
    if (!lead || (actor.role !== 'ADMIN' && lead.assignedToId !== actor.id)) {
      throw AppError.notFound('Lead not found.');
    }
    return { id: lead.id, name: lead.name, phone: lead.phone, city: lead.city, productsOfInterest: lead.productsOfInterest };
  }
  async recordSent(actor: ActorRef, leadId: string, number: string, _kind?: 'BROCHURE' | 'FILES') {
    this.sent.push({ leadId, number, by: actor.id });
  }
  async recordSeen(leadId: string, number: string) {
    this.seen.push({ leadId, number });
  }
}

export class FakeDirectory implements UserDirectoryPort {
  users: DirectoryUser[] = [
    { id: 'sales1', name: 'Ravi', phone: '9876543210' },
    { id: 'admin1', name: 'Owner' },
  ];
  async find(ids: string[]) {
    return this.users.filter((u) => ids.includes(u.id));
  }
}

export class FakeEvents implements ProposalEventsPort {
  seen: ProposalSeenEvent[] = [];
  sent: ProposalSentEvent[] = [];
  proposalSeen(e: ProposalSeenEvent) {
    this.seen.push(e);
  }
  proposalSent(e: ProposalSentEvent) {
    this.sent.push(e);
  }
}

export const sales1: ActorRef = { id: 'sales1', role: 'SALES' };
export const sales2: ActorRef = { id: 'sales2', role: 'SALES' };
export const admin: ActorRef = { id: 'admin1', role: 'ADMIN' };

export class FakeSettings implements ProposalSettingsPort {
  terms = 'DEFAULT TERMS';
  companyProfile: CompanyProfile = {
    name: 'Vaastu Kitchen',
    tagline: 'Modular Kitchen & Furniture',
    address: 'Siliguri',
    phone: '+91 98004 88882',
  };
  async defaultTerms() {
    return this.terms;
  }
  async company() {
    return this.companyProfile;
  }
}

export function world(now: () => Date = () => new Date('2026-11-10T10:00:00Z')) {
  const proposals = new FakeProposals();
  const gateway = new FakeGateway();
  const directory = new FakeDirectory();
  const events = new FakeEvents();
  const numbers = new FakeNumbers();
  const tokens = new FakeTokens();
  const links = new ProposalLinks('https://admin.example.com/');
  const settings = new FakeSettings();
  const templateStore = new FakeTemplateStore();
  const templates = new TemplateResolver(templateStore);
  const access = new ProposalAccess(proposals, gateway);
  const storage = fakeStorage;
  const views = new ProposalViewBuilder(directory, links, storage);
  return {
    storage,
    proposals,
    gateway,
    directory,
    events,
    numbers,
    tokens,
    links,
    access,
    views,
    settings,
    templateStore,
    templates,
    now,
  };
}

export const item = (over = {}) => ({
  title: 'L-shaped kitchen',
  quantity: 1,
  unitPrice: 450_000,
  ...over,
});

/** Records what would be sent as a WhatsApp message; can be switched off or made to fail. */
export class FakeMessenger implements ProposalMessengerPort {
  configured = true;
  pdfConfigured = true;
  fail = false;
  sent: Array<{
    to: string;
    firstName: string;
    number: string;
    companyName: string;
    token: string;
    idempotencyKey?: string;
    pdf?: { headerMediaLink: string };
  }> = [];
  async describeTemplates() {
    return { link: null, pdf: null };
  }
  async sendLink(input: (typeof this.sent)[number]) {
    if (this.fail) throw AppError.unavailable('WhatsApp could not send the message.');
    this.sent.push(input);
    return { messageId: `msg${this.sent.length}` };
  }
}

const deleted: string[] = [];
export const fakeStorage = {
  rootFolder: 'test',
  signImageUpload: () => ({
    url: 'u',
    method: 'POST',
    fileField: 'file',
    fields: {},
    expiresAt: '',
  }),
  signFileUpload: () => ({
    url: 'u',
    method: 'POST',
    fileField: 'file',
    fields: {},
    expiresAt: '',
  }),
  imageUrls: (id: string) => ({ url: `img:${id}`, thumbUrl: `thumb:${id}` }),
  videoUrls: (id: string) => ({ url: `vid:${id}`, thumbUrl: `poster:${id}` }),
  fileUrls: (id: string) => ({ url: `file:${id}`, thumbUrl: null, downloadUrl: `dl:${id}` }),
  deleted,
  async deleteAsset(id: string) {
    deleted.push(id);
  },
} as unknown as StoragePort & { deleted: string[] };
