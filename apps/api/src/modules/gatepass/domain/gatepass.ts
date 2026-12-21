import type { GatePassItemDto, GatePassStatus } from '@vastu/contracts';

export interface GatePass {
  id: string;
  number: string;
  projectId: string;
  projectName: string;
  customerName: string | null;
  siteAddress: string | null;
  status: GatePassStatus;
  items: GatePassItemDto[];
  carrierName: string;
  carrierPhone: string | null;
  vehicleNo: string | null;
  note: string | null;
  issuedById: string;
  issuedAt: Date;
  goneOutById: string | null;
  goneOutAt: Date | null;
  cancelledById: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
}
export type NewGatePass = Pick<
  GatePass,
  | 'projectId'
  | 'projectName'
  | 'customerName'
  | 'siteAddress'
  | 'items'
  | 'carrierName'
  | 'carrierPhone'
  | 'vehicleNo'
  | 'note'
  | 'issuedById'
  | 'issuedAt'
>;

export interface GatePassRepositoryPort {
  /** Gives the pass its number (GP-year-0001). */
  create(pass: NewGatePass): Promise<GatePass>;
  findById(id: string): Promise<GatePass | null>;
  ofProject(projectId: string): Promise<GatePass[]>;
  list(status: GatePassStatus | undefined): Promise<GatePass[]>;
  /** Atomic ISSUED → GONE_OUT. Null if it was not waiting. */
  markGoneOut(id: string, byId: string, at: Date): Promise<GatePass | null>;
  /** Atomic ISSUED → CANCELLED. Null if it was not waiting. */
  cancel(id: string, byId: string, at: Date, reason: string): Promise<GatePass | null>;
  /** Guards two passes made at once for one project. */
  version(projectId: string): Promise<number>;
  /** Moves the version on. False when someone else got there first. */
  claim(projectId: string, version: number): Promise<boolean>;
}
