import type {
  OpsItemKey,
  OpsMediaKind,
  OpsStageKey,
  OpsStageStatus,
  PaymentMode,
  RequirementStatus,
} from '@vastu/contracts';

/** A file, photo, video or voice note stored with the storage provider. */
export interface OpsMedia {
  kind: OpsMediaKind;
  publicId: string;
  fileName: string | null;
  bytes: number | null;
  durationSec: number | null;
  resourceType: 'image' | 'video' | 'raw' | null;
  format: string | null;
  /** Who uploaded it (null for files from before this was kept). */
  byId: string | null;
}

export interface OpsItem {
  key: OpsItemKey;
  done: boolean;
  doneAt: Date | null;
  doneById: string | null;
  files: OpsMedia[];
}

export interface ForecastChange {
  /** `YYYY-MM-DD`; null the first time a forecast is set. */
  from: string | null;
  to: string;
  reason: string | null;
  byId: string;
  at: Date;
}

/** One receipt: part or all of what the customer owes. */
export interface OpsPayment {
  id: string;
  amount: number;
  mode: PaymentMode;
  /** `YYYY-MM-DD`. */
  paidOn: string;
  reference: string | null;
  note: string | null;
  byId: string;
  at: Date;
}

export interface OpsStage {
  key: OpsStageKey;
  status: OpsStageStatus;
  ownerId: string | null;
  /** `YYYY-MM-DD` in the business calendar. */
  forecastOn: string | null;
  forecastChanges: ForecastChange[];
  startedAt: Date | null;
  doneAt: Date | null;
  doneById: string | null;
  note: string | null;
  items: OpsItem[];
}

export interface OpsRequirement {
  id: string;
  text: string;
  media: OpsMedia[];
  status: RequirementStatus;
  raisedById: string;
  raisedAt: Date;
  resolvedById: string | null;
  resolvedAt: Date | null;
  resolution: string | null;
}

/** One per project, created by "Send to production". */
export interface OpsRecord {
  id: string;
  projectId: string;
  stages: OpsStage[];
  requirements: OpsRequirement[];
  /** Receipts, oldest first. Recorded any time after "Send to production". */
  payments: OpsPayment[];
  /** Chargeable extra requirements, added to the order value. */
  charges?: OpsCharge[];
  /** Kept so the payment history can say a charge was taken off. Never counted. */
  removedCharges?: Array<OpsCharge & { removedOn: string; removedById: string | null }>;
  startedAt: Date;
  startedById: string;
  /** Stages mirror the project's locked to-dos. */
  fromTodos?: boolean;
}

export type NewOpsRecord = Omit<OpsRecord, 'id'>;

export interface OpsCharge {
  todoId: string;
  label: string;
  amount: number;
  /** Absent on charges saved before the history. */
  description?: string | null;
  on?: string;
  byId?: string | null;
}
