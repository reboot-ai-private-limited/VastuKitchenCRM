/** Who acted. The name is looked up when the line is written, so callers pass only id and role. */
export interface AuditActor {
  id: string;
  role: string;
}

export interface AuditRecordInput {
  actor: AuditActor | null;
  action: string;
  entity: string;
  entityId?: string | null;
  entityLabel?: string | null;
  before?: unknown;
  after?: unknown;
}

/** The only thing another module may import from `audit/`. Never throws: a log failure must not undo the action. */
export interface AuditPublicContract {
  record(input: AuditRecordInput): Promise<void>;
}
