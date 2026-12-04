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
