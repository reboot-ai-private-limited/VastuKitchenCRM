import {
  normalizePhoneInput,
  toE164Phone,
  type RoleName,
  type WhatsappContactMatchStatus,
} from '@vastu/contracts';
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
}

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
  }
  return byPhone;
}

function matchFromLeads(leads: Map<string, CrmContactRecord> | undefined): ConversationMatchInfo {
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
  };
}

/**
 * Enforces WhatsApp CRM ownership rules for listing, searching, reading, and marking read:
 * - ADMIN sees every conversation, including unmatched and ambiguous numbers.
 * - Non-admin staff never see unmatched or ambiguous numbers (Admin handles those by default).
 * - Staff with `scope === 'assigned'` see only conversations unambiguously matched to a lead
 *   assigned to them. Direct-by-ID access to any other conversation returns 404 NOT FOUND.
 */
export class WhatsappAccess {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly contacts: WhatsappCrmContactsPort,
  ) {}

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
      result.set(addr, matchFromLeads(byPhone.get(norm)));
    }
    return result;
  }

  /**
   * Returns the E.164 customer addresses an assigned-scope actor may access, or `undefined` when
   * the actor has unrestricted Admin visibility.
   */
  async allowedAddressesFor(actor: WhatsappActor): Promise<string[] | undefined> {
    if (actor.role === 'ADMIN') return undefined;

    if (scopeFor(actor, 'whatsapp') === 'all') {
      // Non-admin with ALL scope still excludes unmatched/ambiguous in list filtering below.
      return undefined;
    }

    const assignedPhones = await this.contacts.findAssignedContactPhones(actor.id);
    if (assignedPhones.length === 0) return [];

    const normalizedSet = new Set(assignedPhones.map(normalizePhoneInput).filter(Boolean));
    const records = await this.contacts.findContactsByPhones([...normalizedSet]);
    const byPhone = indexContactsByPhone(records);

    const allowed = new Set<string>();
    for (const norm of normalizedSet) {
      const match = matchFromLeads(byPhone.get(norm));
      if (match.contactMatchStatus === 'MATCHED' && match.assignedToId === actor.id) {
        allowed.add(toE164Phone(norm));
      }
    }
    return [...allowed];
  }

  canAccessMatch(actor: WhatsappActor, match: ConversationMatchInfo): boolean {
    if (actor.role === 'ADMIN') return true;
    if (match.contactMatchStatus !== 'MATCHED') return false;
    if (scopeFor(actor, 'whatsapp') === 'all') return true;
    return match.assignedToId === actor.id;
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
    if (!this.canAccessMatch(actor, match)) {
      throw AppError.notFound('Conversation not found.');
    }

    return { conversation, match };
  }
}
