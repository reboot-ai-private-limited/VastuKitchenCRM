import type { VisitMediaKind, VisitPurpose } from '@vastu/contracts';

export interface VisitMedia {
  kind: VisitMediaKind;
  publicId: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
  durationSec: number | null;
}

export interface Visit {
  id: string;
  leadId: string;
  userId: string;
  at: Date;
  latitude: number | null;
  longitude: number | null;
  note: string | null;
  photoUrl: string | null;
  media: VisitMedia[];
  purpose: VisitPurpose | null;
  /** GPS accuracy in metres; null when no location or not known. */
  accuracyM: number | null;
}

export type NewVisit = Omit<Visit, 'id'>;
