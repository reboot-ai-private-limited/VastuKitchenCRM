import type {
  CreatePostBodyDto,
  CreateProjectBodyDto,
  DesignStage,
  ListPostsQueryDto,
  ListProjectsQueryDto,
  PaginatedDto,
  PostDto,
  PostPageDto,
  ProjectActivityDto,
  ProjectActivityType,
  ProjectDto,
  ProjectStage,
  ProjectStep,
  RoleName,
  UpdateProjectBodyDto,
} from '@vastu/contracts';
import type { OperationOptions } from '@/shared/idempotency/operationIdempotency.js';

/** The only thing another module may import from `projects/`. */
export interface ProjectUserFeedActivity {
  userId: string;
  posts: number;
  comments: number;
  firstAt: Date;
  lastAt: Date;
}

/** Something a customer did on a project that the team may need to answer. */
export interface CustomerFeedItem {
  kind: 'POST' | 'COMMENT' | 'APPROVAL';
  at: Date;
  projectId: string;
  postId: string;
  authorId: string;
  snippet: string | null;
  hasPhotos: boolean;
}

export interface CustomerProjectSummary {
  orderNumber?: string | null;
  id: string;
  name: string;
  customerId: string;
  stage: ProjectStage;
  createdAt: Date;
}

export interface ProjectsPublicContract {
  /** Read-only, for the dashboard: how many projects are in each stage. */
  countByStage(): Promise<Record<ProjectStage, number>>;
  /** Read-only, for the dashboard: posts and comments each person wrote in `[from, to)`. */
  feedActivitySummary(from: Date, to: Date): Promise<ProjectUserFeedActivity[]>;
  /** Read-only, for the dashboard: the latest customer posts, comments and approvals, newest first. */
  recentCustomerActivity(limit: number): Promise<CustomerFeedItem[]>;
  /**
   * Creates the project for a lead that was just won. IDEMPOTENT: one project per won lead, so a
   * replayed `lead.won` event creates nothing. Called by the composition root's subscriber.
   */
  createFromWonLead(event: {
    leadId: string;
    customerId: string;
    name: string;
    byUserId: string;
    /** An existing customer's lead started again: make one MORE project (not idempotent per lead). */
    again?: boolean;
    /** When it was won: decides which quotations these projects can use. */
    at?: Date;
    /** The projects chosen. Empty: none. Left out: one, of `projectTypeId`. */
    projects?: Array<{
      siteAddress?: string | undefined;
      salesBrief?: import('@vastu/contracts').SalesBriefDto | undefined;
      projectTypeId: string | null;
      name: string | null;
      interestKeys: string[];
    }>;
    /** Which master to-do list the project gets. Left out: the original one. */
    projectTypeId?: string;
  }): Promise<void>;
  /** Every project of these customers, newest first: for the Customers list and page. */
  getCustomerProjects(customerIds: string[]): Promise<CustomerProjectSummary[]>;

  /** Admin or member (never the customer): the project's name and members, or NOT FOUND. */
  getMembership(
    actor: { id: string; role: RoleName },
    projectId: string,
  ): Promise<{
    id: string;
    name: string;
    memberIds: string[];
    /** Assigned, but join only once payment is cleared (Dispatch, Installation). */
    pendingMemberIds: string[];
    stage: ProjectStage;
  }>;
  /**
   * What `actor` is on this project — `ADMIN`, `MEMBER` or `CUSTOMER` — with its members and
   * customer. NOT FOUND for anyone else. (Unlike `getMembership`, the customer is allowed.)
   */
  getProjectAccess(
    actor: { id: string; role: RoleName },
    projectId: string,
  ): Promise<{
    id: string;
    name: string;
    memberIds: string[];
    customerId: string;
    role: 'ADMIN' | 'MEMBER' | 'CUSTOMER';
    stage: ProjectStage;
  }>;
  /**
   * A project's basics WITHOUT any access check — for modules that apply their own rules (e.g.
   * complaints: reception may raise one on any project). Null when there is no such project.
   */
  getProjectBasics(projectId: string): Promise<{
    id: string;
    name: string;
    memberIds: string[];
    customerId: string;
    leadId: string | null;
    stage: ProjectStage;
    designStage: DesignStage;
    /** Which master to-do list it was given. Null: the original one. */
    projectTypeId: string | null;
    designerId: string | null;
    siteAddress: string | null;
    /** One team lead per department. */
    leadIds: string[];
    /** Assigned, but join only once payment is cleared (Dispatch, Installation). */
    pendingMemberIds: string[];
    /** The order value (₹), what the customer owes in total. */
    value: number | null;
  } | null>;
  /**
   * Adds the customer's sales person to the project (handover time) and says who they are; null
   * when there is nobody.
   */
  joinSalesOwner(projectId: string): Promise<string | null>;
  /**
   * Puts a staff member on their department's team (its lead if it has none), replacing nobody.
   * `byId` is told nothing. No access check.
   */
  addToDepartmentTeam(projectId: string, userId: string, byId: string | null): Promise<void>;
  /** The lead was reassigned: joins the new owner to its projects that are at handover. */
  salesOwnerChanged(leadId: string): Promise<Array<{ projectId: string; ownerId: string }>>;
  /** Sets the order value (from the payment panel). */
  setValue(projectId: string, value: number): Promise<void>;
  /** Operations cleared the payment: Dispatch / Installation people waiting on it join now. */
  markPaymentCleared(projectId: string): Promise<void>;
  /** The "Design approved" to-do was marked (or unmarked) "Not needed". Never undoes an approval. */
  setDesignNotNeeded(projectId: string, notNeeded: boolean): Promise<void>;
  /** The design to-do's step. Never changes an approved, not-needed or closed project. */
  setDesignProgress(projectId: string, stage: 'NOT_STARTED' | 'IN_DESIGN' | 'SHARED'): Promise<void>;
  /** Operations moves the project's stage (never touches a CLOSED project). */
  setStageFromOps(projectId: string, stage: 'PRODUCTION' | 'SITE'): Promise<void>;
  /** Operations sets the project's status: its current production step and whether it is late. */
  setStep(projectId: string, step: ProjectStep, late: boolean): Promise<void>;
  /**
   * Handover: closes the project exactly like the Close button (needs the Final Delivery post),
   * as `actor`, who must be the Admin or a member.
   */
  closeProject(actor: { id: string; role: RoleName }, projectId: string): Promise<void>;
  /** Names of these projects, for whoever asks (e.g. reminder text). Unknown ids are absent. */
  getProjectNames(projectIds: string[]): Promise<Array<{ id: string; name: string }>>;
  /** Adds a line to the project's team timeline. */
  recordActivity(
    projectId: string,
    activity: {
      type: ProjectActivityType;
      actorId: string | null;
      data: Record<string, unknown>;
      /** Kept out of the project chat; still in the to-do's own history. */
      hidden?: boolean;
    },
  ): Promise<void>;
  /** One to-do's history lines, oldest first, hidden ones included. No access check. */
  todoActivity(projectId: string, todoId: string): Promise<ProjectActivityDto[]>;
  /** Of these projects, the ones `actor` may use as staff (Admin: all; otherwise a member), with names. */
  filterAccessible(
    actor: { id: string; role: RoleName },
    projectIds: string[],
  ): Promise<Array<{ id: string; name: string }>>;
  /** Ids of up to 500 projects visible to `actor` under live project access rules. */
  listAccessibleIds(actor: { id: string; role: RoleName; isLead?: boolean }): Promise<string[]>;
  listProjects(
    actor: { id: string; role: RoleName; isLead?: boolean },
    query: ListProjectsQueryDto,
  ): Promise<PaginatedDto<ProjectDto>>;
  createProject(
    actor: { id: string; role: RoleName; isLead?: boolean },
    body: CreateProjectBodyDto,
    opts?: OperationOptions,
  ): Promise<ProjectDto>;
  getProject(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
  ): Promise<ProjectDto>;
  updateProject(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: UpdateProjectBodyDto,
  ): Promise<ProjectDto>;
  changeDesignStage(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    designStage: DesignStage,
  ): Promise<ProjectDto>;
  listPosts(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    query: ListPostsQueryDto,
  ): Promise<PostPageDto>;
  createPost(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: CreatePostBodyDto,
    opts?: OperationOptions,
  ): Promise<PostDto>;
}
