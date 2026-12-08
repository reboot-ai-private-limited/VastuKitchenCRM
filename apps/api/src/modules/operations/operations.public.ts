import type {
  CompleteStageBodyDto,
  ListOpsQueryDto,
  OpsCardDto,
  OpsItemKey,
  OpsProjectDto,
  OpsStageKey,
  RecordPaymentBodyDto,
  RoleName,
  SetForecastBodyDto,
  SetItemBodyDto,
} from '@vastu/contracts';

/** The only thing another module may import from `operations/`. */
export interface OperationsPublicContract {
  /** What the locked to-dos need to know about a project's Production record. */
  todoState(projectId: string): Promise<{
    /** Started by hand in Production: the to-dos must not take it over. */
    inProduction: boolean;
    /** The record follows the to-dos. */
    driven: boolean;
    paid: number;
    orderValue: number | null;
    openRequirements: number;
  }>;
  todoSnapshot(projectId: string): Promise<{
    items: Array<{
      key: string;
      done: boolean;
      dueOn: string | null;
      files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>;
    }>;
  }>;
  /** False when the project has no Production record yet to charge it to. */
  setCharge(
    projectId: string,
    todoId: string,
    label: string,
    amount: number | null,
    about?: { description?: string | null; byId?: string | null },
  ): Promise<boolean>;
  takeOverByTodos(projectId: string): Promise<void>;
  /** Makes Production say what the project's locked to-dos say. */
  mirrorTodos(
    projectId: string,
    byId: string,
    todos: Array<{ key: string; done: boolean; dueOn: string | null }>,
  ): Promise<void>;
  /**
   * For the reminders run: alerts every stage past its forecast and not done. Safe to repeat: once
   * per stage per day. Returns how many alerts went out.
   */
  alertOverdue(): Promise<number>;
  /** At start-up: lets Dispatch / Installation into every job whose payment is already done. */
  repairClearances(): Promise<number>;
  listBoard(
    actor: { id: string; role: RoleName; isLead?: boolean },
    query: ListOpsQueryDto,
  ): Promise<OpsCardDto[]>;
  getProjectOps(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
  ): Promise<OpsProjectDto>;
  startOps(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
  ): Promise<OpsProjectDto>;
  setForecast(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    stage: OpsStageKey,
    body: SetForecastBodyDto,
  ): Promise<OpsProjectDto>;
  setItem(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    stage: OpsStageKey,
    item: OpsItemKey,
    body: SetItemBodyDto,
  ): Promise<OpsProjectDto>;
  completeStage(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    stage: OpsStageKey,
    body: CompleteStageBodyDto,
  ): Promise<OpsProjectDto>;
  recordPayment(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: RecordPaymentBodyDto,
  ): Promise<OpsProjectDto>;
}
