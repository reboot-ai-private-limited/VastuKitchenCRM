import type { StaffRole } from '@vastu/contracts';

export interface Designation {
  id: string;
  name: string;
  active: boolean;
  /** App access given when this designation is chosen. A default, not a lock. */
  role: StaffRole | null;
}

export type DesignationView = Designation & { people: number };
