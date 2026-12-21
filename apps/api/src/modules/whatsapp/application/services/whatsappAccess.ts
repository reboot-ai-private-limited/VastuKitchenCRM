import {
  normalizePhoneInput,
  toE164Phone,
  type RoleName,
  type WhatsappContactMatchStatus,
} from '@vastu/contracts';
import { permission } from '@/shared/access/permissions.js';
import { scopeFor } from '@/shared/access/scope.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { WhatsappConversation } from '../../domain/conversation.entity.js';
import type {
  CrmContactRecord,
  WhatsappCrmContactsPort,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';

export interface WhatsappActor {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

export interface ConversationMatchInfo {
  contactMatchStatus: WhatsappContactMatchStatus;
  leadId: string | null;
  assignedToId: string | null;
  crmName: string | null;
  phoneLabel?: string | null;
  ownerName?: string | null;
  teamIds?: string[];
  canAssign?: boolean;
}

/** Which chats a list should hold: only `allowed` addresses, or everything but `excluded`. */
export interface AddressScope {
  allowedCustomerAddresses?: string[] | undefined;
  excludedCustomerAddresses?: string[] | undefined;
}

export interface ChatFilter {
  view?: 'mine' | 'all' | undefined;
  owner?: string | undefined;
}

const isSalesLeader = (actor: WhatsappActor) => actor.role === 'SALES' && actor.isLead === true;

const UNMATCHED: ConversationMatchInfo = {
  contactMatchStatus: 'UNMATCHED',
  leadId: null,
  assignedToId: null,
  crmName: null,
};

function toNormalizedCrmPhone(customerAddress: string): string | null {
  if (!customerAddress || customerAddress.startsWith('user:')) return null;
  const normalized = normalizePhoneInput(customerAddress);
  return normalized || null;
}

function indexContactsByPhone(records: CrmContactRecord[]): Map<string, Map<string, CrmContactRecord>> {
  const byPhone = new Map<string, Map<string, CrmContactRecord>>();
  const add = (raw: string | null, rec: CrmContactRecord) => {
    if (!raw) return;
    const norm = normalizePhoneInput(raw);
    if (!norm) return;
    let set = byPhone.get(norm);
    if (!set) {
      set = new Map<string, CrmContactRecord>();
      byPhone.set(norm, set);
    }
    set.set(rec.id, rec);
  };
  for (const r of records) {
    add(r.phone, r);
    add(r.altPhone, r);
    for (const p of r.otherPhones ?? []) add(p.phone, r);
  }
  return byPhone;
}

function labelOf(lead: CrmContactRecord, phone: string): string | null {
  if (normalizePhoneInput(lead.phone) === phone) return null;
  if (lead.altPhone && normalizePhoneInput(lead.altPhone) === phone) return 'Alternate';
  return lead.otherPhones?.find((p) => normalizePhoneInput(p.phone) === phone)?.label ?? null;
}

function matchFromLeads(
  leads: Map<string, CrmContactRecord> | undefined,
  phone: string,
): ConversationMatchInfo {
  if (!leads || leads.size === 0) return UNMATCHED;
  if (leads.size > 1) {
    return {
      contactMatchStatus: 'AMBIGUOUS',
      leadId: null,
      assignedToId: null,
      crmName: null,
    };
  }
  const [only] = leads.values();
  if (!only) return UNMATCHED;
  return {
    contactMatchStatus: 'MATCHED',
    leadId: only.id,
    assignedToId: only.assignedToId,
    crmName: only.name,
    phoneLabel: labelOf(only, phone),
    ownerName: only.assignedToName ?? null,
    teamIds: only.teamIds ?? [],
  };
}

/**
 * The chat follows the lead's owner:
 * - ADMIN sees every conversation, including unmatched and ambiguous numbers.
 * - A Sales leader sees those too, so a new enquiry does not wait for the Admin.
 * - Nobody else sees unmatched or ambiguous numbers.
 * - Staff with `scope === 'assigned'` see only chats of leads they own.
 * - A Sales leader sees the team's; unassigned ones only while the leads setting allows.
 * Anything else reads as 404 NOT FOUND.
 */
export class WhatsappAccess {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly contacts: WhatsappCrmContactsPort,
    /** The `leads.leadersHandOutUnassigned` setting. */
    private readonly leadersSeeUnassigned: () => Promise<boolean> = async () => true,
    /** The `whatsapp.leadersSeeAll` setting. */
    private readonly leadersSeeAll: () => Promise<boolean> = async () => true,
  ) {}

  /** The whole team's chats: the grid's "All", or a team lead while the setting lets leaders. */
  private async seesTeamChats(actor: WhatsappActor): Promise<boolean> {
    if (actor.role === 'ADMIN') return true;
    if (await this.leadersSeeAll()) return scopeFor(actor, 'whatsapp') === 'all';
    return permission(actor.role, 'whatsapp').scope === 'ALL';
  }

  private async seesUnknown(actor: WhatsappActor): Promise<boolean> {
    return actor.role === 'ADMIN' || (isSalesLeader(actor) && (await this.seesTeamChats(actor)));
  }

  private async seesUnassigned(actor: WhatsappActor): Promise<boolean> {
    return !isSalesLeader(actor) || (await this.leadersSeeUnassigned());
  }

  async resolveMatchesForAddresses(
    addresses: string[],
  ): Promise<Map<string, ConversationMatchInfo>> {
    const result = new Map<string, ConversationMatchInfo>();
    const normByAddress = new Map<string, string>();
    const uniquePhones = new Set<string>();

    for (const addr of addresses) {
      const norm = toNormalizedCrmPhone(addr);
      if (norm) {
        normByAddress.set(addr, norm);
        uniquePhones.add(norm);
      } else {
        result.set(addr, UNMATCHED);
      }
    }

    const records =
      uniquePhones.size > 0 ? await this.contacts.findContactsByPhones([...uniquePhones]) : [];
    const byPhone = indexContactsByPhone(records);

    for (const [addr, norm] of normByAddress.entries()) {
      result.set(addr, matchFromLeads(byPhone.get(norm), norm));
    }
    return result;
  }

  /**
   * The addresses a list must be limited to, worked out before paging so pages and totals are
   * right. A filter the reader may not use is ignored.
   */
  async addressScopeFor(actor: WhatsappActor, filter: ChatFilter = {}): Promise<AddressScope> {
    if (!(await this.seesTeamChats(actor))) return this.only({ ownerId: actor.id });
    if (filter.view === 'mine') return this.only({ ownerId: actor.id });

    const admin = actor.role === 'ADMIN';
    const unassignedToo = await this.seesUnassigned(actor);
    if (filter.owner === 'unassigned') {
      return unassignedToo ? this.only({ ownerId: null }) : { allowedCustomerAddresses: [] };
    }
    if (filter.owner === 'unknown' && (await this.seesUnknown(actor))) {
      return { excludedCustomerAddresses: await this.matchedAddresses({}) };
    }
    if (filter.owner && filter.owner !== 'unknown') return this.only({ ownerId: filter.owner });
    if (admin) return {};
    if (!(await this.seesUnknown(actor))) return this.only({ ownedOnly: !unassignedToo });
    // Unknown numbers plus every lead's chat, less the unassigned ones while the setting says so.
    return unassignedToo ? {} : { excludedCustomerAddresses: await this.matchedAddresses({ ownerId: null }) };
  }

  private async only(filter: { ownerId?: string | null; ownedOnly?: boolean }) {
    return { allowedCustomerAddresses: await this.matchedAddresses(filter) };
  }

  /** E.164 addresses that match exactly one lead among those the filter picks. */
  private async matchedAddresses(filter: {
    ownerId?: string | null;
    ownedOnly?: boolean;
  }): Promise<string[]> {
    const phones = await this.contacts.findContactPhones(filter);
    const wanted = new Set(phones.map(normalizePhoneInput).filter(Boolean));
    if (wanted.size === 0) return [];
    const byPhone = indexContactsByPhone(await this.contacts.findContactsByPhones([...wanted]));
    return [...wanted].filter((n) => byPhone.get(n)?.size === 1).map(toE164Phone);
  }

  /** The match with `canAssign` filled in, or `null` when the reader may not see the chat. */
  async authorize(
    actor: WhatsappActor,
    match: ConversationMatchInfo,
  ): Promise<ConversationMatchInfo | null> {
    const matched = match.contactMatchStatus === 'MATCHED';
    if (actor.role === 'ADMIN') return { ...match, canAssign: matched };
    if (!matched) return (await this.seesUnknown(actor)) ? { ...match, canAssign: false } : null;
    const free = match.assignedToId === null;
    const own = match.assignedToId === actor.id;
    if (!own) {
      if (!(await this.seesTeamChats(actor))) return null;
      if (free && !(await this.seesUnassigned(actor))) return null;
    }
    // Same rule as handing out a lead: the unassigned ones, or one the leader is working on.
    const canAssign =
      isSalesLeader(actor) && (free || (match.teamIds ?? []).includes(actor.id));
    return { ...match, canAssign };
  }

  async loadAuthorizedConversation(
    actor: WhatsappActor,
    conversationId: string,
  ): Promise<{ conversation: WhatsappConversation; match: ConversationMatchInfo }> {
    const conversation = await this.repo.findConversationById(conversationId);
    if (!conversation) {
      throw AppError.notFound('Conversation not found.');
    }

    const matches = await this.resolveMatchesForAddresses([conversation.customerAddress]);
    const match = matches.get(conversation.customerAddress) ?? UNMATCHED;
    const allowed = await this.authorize(actor, match);
    if (!allowed) {
      throw AppError.notFound('Conversation not found.');
    }

    return { conversation, match: allowed };
  }
}
