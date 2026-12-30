import type { NewProposal, Proposal, ProposalPatch, WhatsappSend } from './proposal.entity.js';
import type { ProposalKind, ProposalStatus } from '@vastu/contracts';

export interface ReminderWindow {
  before: Date;
  after: Date;
  limit: number;
}

export interface ProposalListFilter {
  page: number;
  pageSize: number;
  leadId?: string | undefined;
  status?: ProposalStatus | undefined;
  createdById?: string | undefined;
  kind?: ProposalKind | undefined;
  search?: string | undefined;
  converted?: boolean | undefined;
  type?: string | undefined;
  /** `[dateFrom, dateBefore)`, on `convertedAt` when `converted`, else on `createdAt`. */
  dateFrom?: Date | undefined;
  dateBefore?: Date | undefined;
}

export interface ProposalRepositoryPort {
  create(proposal: NewProposal): Promise<Proposal>;
  findById(id: string): Promise<Proposal | null>;
  findByToken(token: string): Promise<Proposal | null>;
  /** Changes a DRAFT only. Null when the proposal is missing or already sent. */
  updateDraft(id: string, patch: ProposalPatch): Promise<Proposal | null>;
  /** Replaces a proposal's files, draft or sent (files can be added or removed after sending). */
  setFiles(id: string, files: Proposal['files']): Promise<Proposal | null>;
  /** Relabels a proposal, draft or sent. */
  setTypes(id: string, productTypes: string[]): Promise<Proposal | null>;
  /**
   * Marks the lead's latest proposal (FILES) sent by `at` as the one that converted it. One already
   * marked keeps its first date.
   */
  markConverted(leadId: string, at: Date): Promise<void>;
  /**
   * The sent proposals that a win at `at` can use, latest first: sent since the previous win, so a
   * repeat project never takes an earlier project's quotation.
   */
  findSentForWin(leadId: string, at: Date): Promise<Proposal[]>;
  markConvertedIds(ids: string[], at: Date): Promise<void>;
  /** Removes the lead's most recent conversion mark. */
  unmarkConverted(leadId: string): Promise<void>;
  /** Deletes a DRAFT only. False when missing or already sent. */
  /** Removes the proposal in any status; its public link stops working with it. */
  deleteById(id: string): Promise<boolean>;
  /** DRAFT → SENT, atomically. Null when missing or already sent. */
  markSent(id: string, sentAt: Date, sentById: string): Promise<Proposal | null>;
  /** Appends a WhatsApp send record to a SENT proposal. Null when it does not exist. */
  recordWhatsappSend(id: string, send: WhatsappSend): Promise<Proposal | null>;
  /**
   * Counts a view of a SENT proposal. `first` is true only for the very first view, even when
   * several browsers open it at once. Null when the token is unknown or the proposal is a draft.
   */
  addActiveSeconds(token: string, seconds: number): Promise<void>;
  recordSeen(token: string, at: Date): Promise<{ proposal: Proposal; first: boolean } | null>;
  /**
   * SENT proposals never opened whose `sentAt` is in `(after, before)`. Oldest first, at most `limit`.
   * Bounded on both sides so reminder runs stay small however old the data gets.
   */
  findUnseenSent(query: ReminderWindow): Promise<Proposal[]>;
  /** SENT proposals whose `firstSeenAt` is in `(after, before)`. Oldest first, at most `limit`. */
  findSeen(query: ReminderWindow): Promise<Proposal[]>;
  /** The most recently SENT proposal of a lead, or null. (Its total seeds a new project's value.) */
  findLatestSentByLead(leadId: string, kind?: ProposalKind): Promise<Proposal | null>;
  list(filter: ProposalListFilter): Promise<{ items: Proposal[]; total: number }>;
}
