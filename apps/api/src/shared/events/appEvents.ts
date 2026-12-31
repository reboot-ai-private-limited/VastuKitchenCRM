import { EventEmitter } from 'node:events';
import { logger } from '@/shared/logging/logger.js';

export interface LeadWonChangedEvent {
  leadId: string;
  won: boolean;
  at: Date;
}

/**
 * In-process event bus: how a LOWER tier tells a HIGHER one something happened without importing
 * it (e.g. leads → projects). The emitting module only knows this file; subscribers are
 * registered at the composition root (`container.ts` / `server.ts`).
 *
 * A handler that throws is logged, never propagated: the emitter's request has already
 * succeeded. Subscribers must therefore be IDEMPOTENT and safe to re-run.
 */
export interface LeadWonEvent {
  leadId: string;
  customerId: string;
  name: string;
  phone: string;
  /** Who marked it won. */
  byUserId: string;
  /** True when an existing customer's lead was started again: this win makes ANOTHER project. */
  again?: boolean;
  /** When it was won. */
  at?: Date;
  /** The projects chosen by whoever won it. Empty: none. Left out: they were not asked. */
  projects?: Array<{
    siteAddress?: string | undefined;
    salesBrief?: import('@vastu/contracts').SalesBriefDto | undefined;
    projectTypeId: string;
    name: string;
  }>;
  /** What the lead was interested in (kitchen, wardrobe …): decides which kind of project to open. */
  interests?: string[];
}

export interface ProposalSeenEvent {
  proposalId: string;
  leadId: string;
  number: string;
  /** BROCHURE or FILES (the priced proposal): decides the alert's wording. */
  kind: 'BROCHURE' | 'FILES';
  /** The sales person who sent it, i.e. who should be told. */
  sentById: string | null;
  customerName: string;
}

/** A draft was sent for the first time (a resend changes nothing and announces nothing). */
export interface ProposalSentEvent {
  proposalId: string;
  leadId: string;
  number: string;
  kind: 'BROCHURE' | 'FILES';
  sentById: string;
  customerName: string;
}

export interface LeadAssignedEvent {
  leadId: string;
  leadName: string;
  leadPhone: string;
  /** The new assignee, or null when the lead was unassigned. */
  toUserId: string | null;
  byUserId: string;
  /** The lead had no owner before this. */
  firstOwner?: boolean;
}

export interface LeadCreatedEvent {
  leadId: string;
  leadName: string;
  leadPhone: string;
  source: string;
  /** The assignee if the lead was created owned, else null (Admins are told instead). */
  assignedToId: string | null;
  byUserId: string;
}

export interface LeadMeasurementDoneEvent {
  leadId: string;
  leadName: string;
  byUserId: string;
}

export interface LeadDesignCompletedEvent {
  leadId: string;
  leadName: string;
  assignedToId: string | null;
  designerName: string;
  mediaCount: number;
  byUserId: string;
}

export interface LeadEstimateDoneEvent {
  leadId: string;
  leadName: string;
  assignedToId: string | null;
  byUserId: string;
}

export interface LeadEstimatorsAssignedEvent {
  leadId: string;
  leadName: string;
  /** Newly added estimators. */
  userIds: string[];
  byUserId: string;
}

export interface LeadTeamAddedEvent {
  leadId: string;
  leadName: string;
  userId: string;
  part: 'MEASUREMENT' | 'DESIGN' | 'ESTIMATE' | 'OTHER';
  byUserId: string;
}

export interface RagDocumentChangedEvent {
  sourceType:
    'LEAD' | 'PROPOSAL' | 'PROJECT_POST' | 'DOC_ACTIVITY' | 'TODO' | 'COMPLAINT' | 'WHATSAPP';
  entityId: string;
  conversationId?: string | null;
  subId?: string | null;
  projectId?: string | null;
  leadId?: string | null;
  visibility: 'CLIENT' | 'TEAM' | 'STAFF_SCOPED' | 'ADMIN_ONLY';
  containsMoney?: boolean;
  title: string;
  header: string;
  body: string;
}

export interface RagDocumentDeletedEvent {
  sourceType: RagDocumentChangedEvent['sourceType'];
  entityId: string;
}

export interface WhatsappInboundTextReceivedEvent {
  conversationId: string;
  messageId: string;
  wamid?: string;
  businessPhoneNumberId?: string;
  customerPhone: string | null;
  text: string;
}

export interface ProjectCreatedEvent {
  projectId: string;
  byUserId: string;
}

export interface AppEventMap {
  'employee.roleChanged': { userId: string; before: string; after: string };
  'employee.departmentChanged': { userId: string; before: string | null; after: string | null };
  'project.created': ProjectCreatedEvent;
  'project.designApproved': { projectId: string };
  'project.paymentsChanged': { projectId: string };
  'todo.filesChanged': {
    projectId: string;
    todoId: string;
    title: string;
    tag: 'PRODUCTION' | 'EXTRA' | null;
    restricted: boolean;
    add: boolean;
    byId: string;
    files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>;
  };
  'lead.created': LeadCreatedEvent;
  'lead.won': LeadWonEvent;
  /** A lead moved into or out of Won (unlike `lead.won`, on every such move). */
  'lead.wonChanged': LeadWonChangedEvent;
  'lead.assigned': LeadAssignedEvent;
  'lead.measurementDone': LeadMeasurementDoneEvent;
  'lead.designCompleted': LeadDesignCompletedEvent;
  'lead.estimateDone': LeadEstimateDoneEvent;
  'lead.estimatorsAssigned': LeadEstimatorsAssignedEvent;
  'lead.reassignmentNeeded': {
    leadId: string; ownerId: string; leadName: string; employeeName: string; at: Date;
  };
  'lead.teamAdded': LeadTeamAddedEvent;
  'proposal.seen': ProposalSeenEvent;
  'proposal.sent': ProposalSentEvent;
  'rag.documentChanged': RagDocumentChangedEvent;
  'rag.documentDeleted': RagDocumentDeletedEvent;
  'whatsapp.inboundTextReceived': WhatsappInboundTextReceivedEvent;
}

export interface EventBus {
  emit<K extends keyof AppEventMap>(event: K, payload: AppEventMap[K]): void;
  on<K extends keyof AppEventMap>(
    event: K,
    handler: (payload: AppEventMap[K]) => void | Promise<void>,
  ): void;
}

export function createEventBus(): EventBus {
  const emitter = new EventEmitter();
  return {
    emit(event, payload) {
      emitter.emit(event, payload);
    },
    on(event, handler) {
      emitter.on(event, (payload: AppEventMap[typeof event]) => {
        Promise.resolve()
          .then(() => handler(payload))
          .catch((err: unknown) =>
            logger.error({ event, err: String(err) }, 'event handler failed'),
          );
      });
    },
  };
}
