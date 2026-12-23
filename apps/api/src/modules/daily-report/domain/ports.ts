import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import type { HrPublicContract } from '@/modules/hr/hr.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';

/**
 * Gate passes made per person. Declared here because gate passes have no place in the module tiers;
 * the composition root passes in their contract, which has this shape.
 */
export interface GatePassCounts {
  madeCounts(from: Date, to: Date): Promise<Array<{ userId: string; passes: number }>>;
}

/** Only reads: each source is the narrow slice of another module's public contract. */
export interface ReportSources {
  leads: Pick<LeadsPublicContract, 'callStats' | 'dashboardCounts' | 'wonLeads' | 'dailyWork'>;
  todos: Pick<TodosPublicContract, 'completedCounts' | 'findOverdue'>;
  gatepass: GatePassCounts;
  complaints: Pick<ComplaintsPublicContract, 'countByStatus'>;
  hr: Pick<HrPublicContract, 'attendanceSummary'>;
  directory: Pick<IdentityPublicContract, 'getStaff'>;
}

export type RecipientDirectory = Pick<IdentityPublicContract, 'getSuperAdmins'>;

export interface ReportMessenger {
  /** False without WhatsApp keys or the template id. */
  readonly configured: boolean;
  send(input: {
    to: string;
    variables: string[];
    idempotencyKey?: string;
  }): Promise<{ messageId: string | null }>;
}

/** One row per day and person, so a restart or a second tick never sends twice. */
export interface SendLog {
  /**
   * Takes the right to send today's report to this person. Returns the values to send (those of the
   * first try, so a retry repeats the same message), or null when it was sent, is being sent, or has
   * used up its tries.
   */
  claim(date: string, userId: string, variables: string[], now: Date): Promise<string[] | null>;
  markSent(date: string, userId: string, messageId: string | null): Promise<void>;
  markFailed(date: string, userId: string, error: string): Promise<void>;
}

export interface ReportSchedule {
  enabled: boolean;
  /** `HH:MM`, business time. */
  time: string;
}
