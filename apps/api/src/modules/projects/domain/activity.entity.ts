import type { ProjectActivityType } from '@vastu/contracts';

/** A compact "change log" line on the project timeline. Team-only: the customer never sees these. */
export interface ProjectActivity {
  id: string;
  projectId: string;
  type: ProjectActivityType;
  actorId: string | null;
  at: Date;
  data: Record<string, unknown>;
  /** Kept out of the project chat (a payment to-do's line); still in that to-do's own history. */
  hidden?: boolean;
}

export type NewProjectActivity = Omit<ProjectActivity, 'id'>;

export interface ActivityListQuery {
  projectId: string;
  before?: Date | undefined;
  limit: number;
  /** Only this to-do's lines (`data.todoId`), hidden ones included. */
  todoId?: string | undefined;
}
