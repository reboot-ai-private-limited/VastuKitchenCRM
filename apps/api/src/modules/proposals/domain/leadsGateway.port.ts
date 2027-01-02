import type { RoleName } from '@vastu/contracts';

export interface ActorRef {
  id: string;
  role: RoleName;
  /** Team leader / department head (ADR-0009 rev. 2). */
  isLead?: boolean | undefined;
}

export interface LeadInfo {
  id: string;
  name: string;
  phone: string;
  city: string | null;
  productsOfInterest: string[];
}

/** What proposals needs from the leads module (the adapter wraps leads' public contract). */
export interface LeadsGatewayPort {
  /** The lead if `actor` may access it; throws NOT FOUND otherwise. */
  getLead(actor: ActorRef, leadId: string): Promise<LeadInfo>;
  /** Only active final estimate files accessible to this actor. */
  getFinalEstimate(
    actor: ActorRef,
    leadId: string,
    id: string,
  ): Promise<
    Array<{
      publicId: string;
      kind: 'IMAGE' | 'VIDEO' | 'FILE';
      fileName: string | null;
      format: string | null;
      resourceType: 'image' | 'video' | 'raw' | null;
      bytes: number | null;
    }>
  >;
  /** A brochure moves the lead to BROCHURE_SENT, a proposal to PROPOSAL_SENT. */
  recordSent(
    actor: ActorRef,
    leadId: string,
    number: string,
    kind: 'BROCHURE' | 'FILES',
  ): Promise<void>;
  recordSeen(leadId: string, number: string, kind: 'BROCHURE' | 'FILES'): Promise<void>;
}
