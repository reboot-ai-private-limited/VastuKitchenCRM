import type { DesignMediaKind, LeadWorkKind } from '@vastu/contracts';

export interface LeadDesignMedia {
  kind: DesignMediaKind;
  publicId: string;
  fileName: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  durationSec: number | null;
  resourceType: 'image' | 'video' | 'raw' | null;
  format: string | null;
}

export interface LeadDesign {
  id: string;
  leadId: string;
  kind: LeadWorkKind;
  final: boolean;
  userId: string;
  at: Date;
  note: string | null;
  deletedAt?: Date;
  deletedById?: string;
  media: LeadDesignMedia[];
}

export type NewLeadDesign = Omit<LeadDesign, 'id'>;

export interface LeadDesignRepositoryPort {
  editMeasurement(previous: LeadDesign, note: string | null, extra: LeadDesignMedia[], byId: string, at: Date): Promise<LeadDesign | null>;
  create(design: NewLeadDesign): Promise<LeadDesign>;
  setDeleted(previous: LeadDesign, deleted: boolean, byId: string, at: Date): Promise<boolean>;
  listByLead(leadId: string, kind: LeadWorkKind, deleted?: boolean): Promise<LeadDesign[]>;
}
