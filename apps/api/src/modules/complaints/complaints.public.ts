import type {
  AddComplaintCommentBodyDto,
  AssignComplaintBodyDto,
  CloseComplaintBodyDto,
  ComplaintCountsDto,
  ComplaintDto,
  ListComplaintsQueryDto,
  PaginatedDto,
  RaiseComplaintBodyDto,
  ReopenComplaintBodyDto,
  ResolveComplaintBodyDto,
  RoleName,
} from '@vastu/contracts';
import type { OperationOptions } from '@/shared/idempotency/operationIdempotency.js';

export interface StaleComplaintState {
  id: string;
  projectId: string;
  projectName: string;
  description: string;
  assignedToId: string | null;
  /** Counts a reopen as a new reminder. */
  reopenCount: number;
  activeSince: Date;
}

/** The only thing another module may import from `complaints/`. */
export interface ComplaintsPublicContract {
  /** Read-only, for the dashboard: how many complaints are in each status (everyone's). */
  countByStatus(): Promise<ComplaintCountsDto>;
  listAccessibleIds(actor: {
    id: string;
    role: RoleName;
    isLead?: boolean;
  }): Promise<string[] | 'ALL'>;
  /** Open or assigned complaints active since before `before`, oldest first, at most `limit`. */
  findStale(window: { before: Date; limit: number }): Promise<StaleComplaintState[]>;
  listComplaints(
    actor: { id: string; role: RoleName; isLead?: boolean },
    query: ListComplaintsQueryDto,
  ): Promise<PaginatedDto<ComplaintDto>>;
  getComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
  ): Promise<ComplaintDto>;
  raiseComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    body: RaiseComplaintBodyDto,
    opts?: OperationOptions,
  ): Promise<ComplaintDto>;
  assignComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
    body: AssignComplaintBodyDto,
    opts?: OperationOptions,
  ): Promise<ComplaintDto>;
  resolveComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
    body: ResolveComplaintBodyDto,
    opts?: OperationOptions,
  ): Promise<ComplaintDto>;
  reopenComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
    body: ReopenComplaintBodyDto,
    opts?: OperationOptions,
  ): Promise<ComplaintDto>;
  closeComplaint(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
    body: CloseComplaintBodyDto,
    opts?: OperationOptions,
  ): Promise<ComplaintDto>;
  addComment(
    actor: { id: string; role: RoleName; isLead?: boolean },
    complaintId: string,
    body: AddComplaintCommentBodyDto,
  ): Promise<ComplaintDto>;
}
