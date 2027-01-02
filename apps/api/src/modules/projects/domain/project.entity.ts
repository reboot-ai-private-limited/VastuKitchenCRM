import type {
  DesignStage,
  ProjectStage,
  ProjectStep,
  ReviewShareChannel,
} from '@vastu/contracts';

/** The Google review asked for before handover. */
export interface HandoverReview {
  sharedAt: Date | null;
  sharedById: string | null;
  sharedVia: ReviewShareChannel | null;
  doneAt: Date | null;
  doneById: string | null;
  proofPublicId: string | null;
  waivedAt: Date | null;
  waivedById: string | null;
  waivedReason: string | null;
}

export interface Project {
  id: string;
  name: string;
  orderNumber?: string | null;
  /** The customer (a CUSTOMER user). One customer can have many projects. */
  customerId: string;
  /** The lead it came from, if any. A repeat customer's new project has none. */
  leadId: string | null;
  /** Set ONLY for a project auto-created when that lead was won: its unique index makes the creation idempotent. */
  wonLeadId: string | null;
  salesBrief?: import('@vastu/contracts').SalesBriefDto;
  siteAddress: string | null;
  /** Rupees. */
  value: number | null;
  stage: ProjectStage;
  /** The one step it is at (set by design work and operations). */
  step: ProjectStep;
  /** That step is past its planned date. */
  stepLate: boolean;
  designStage: DesignStage;
  /** Which master to-do list it was given. Null: the original one. */
  projectTypeId: string | null;
  /** The primary designer (the "design view" filters on it). Always also in `memberIds`. */
  designerId: string | null;
  /** Staff with access to the project. The customer is separate (`customerId`). */
  memberIds: string[];
  /** One team lead per department (a member whose role is that department). */
  leadIds: string[];
  /**
   * Dispatch / Installation people assigned before the payment is cleared. They are NOT members
   * (so nothing reaches them: no feed, alerts, to-dos) until clearance moves them into `memberIds`.
   */
  pendingMemberIds: string[];
  /**
   * When operations cleared the payment. Until then Dispatch and Installation members are kept out
   * (they must never learn payment status).
   */
  paymentClearedAt: Date | null;
  createdById: string | null;
  /** Null until anything happens with the review. */
  review?: HandoverReview | null;
  closedAt: Date | null;
  createdAt: Date;
}

export type NewProject = Omit<
  Project,
  | 'id'
  | 'createdAt'
  | 'leadIds'
  | 'pendingMemberIds'
  | 'paymentClearedAt'
  | 'step'
  | 'stepLate'
  | 'projectTypeId'
> & {
  projectTypeId?: string | null;
  step?: ProjectStep;
  stepLate?: boolean;
  leadIds?: string[];
  pendingMemberIds?: string[];
  paymentClearedAt?: Date | null;
};
export type ProjectPatch = Partial<
  Pick<
    Project,
    | 'name'
    | 'orderNumber'
    | 'siteAddress'
    | 'value'
    | 'stage'
    | 'step'
    | 'stepLate'
    | 'designStage'
    | 'designerId'
    | 'memberIds'
    | 'leadIds'
    | 'pendingMemberIds'
    | 'paymentClearedAt'
    | 'closedAt'
    | 'review'
  >
>;

export interface ProjectListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  stage?: ProjectStage | undefined;
  step?: ProjectStep | undefined;
  /** Only projects whose current step is past its planned date. */
  late?: boolean | undefined;
  designStage?: DesignStage | undefined;
  designerId?: string | undefined;
  customerId?: string | undefined;
  leadId?: string | undefined;
  /** Only projects this person belongs to (as a member or as the customer). Unset = no restriction. */
  visibleTo?: string | undefined;
  orLeadIds?: string[] | undefined;
  /** With `visibleTo`: ALSO every project in these stages (a department head's oversight). */
  orInStages?: ProjectStage[] | undefined;
  /** Only projects whose payment is cleared (Dispatch / Installation). */
  clearedOnly?: boolean | undefined;
}
