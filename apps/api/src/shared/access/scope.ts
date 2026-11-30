import type { RoleName } from '@vastu/contracts';

/**
 * Whether a list/get sees every record of a module or only those assigned to the caller. The ONE
 * place this is decided — use cases call it instead of branching on role names (ADR-0009).
 * Moving to permissions later means replacing these tables, nothing deeper.
 */
export type Scope = 'all' | 'assigned';
export type ScopedModule = 'leads' | 'proposals' | 'projects' | 'complaints';

const SEES_ALL: Record<ScopedModule, readonly RoleName[]> = {
  leads: ['ADMIN', 'OFFICE'],
  proposals: ['ADMIN'],
  projects: ['ADMIN'],
  complaints: ['ADMIN', 'OFFICE'],
};

/** A team leader / department head sees their whole department's records (ADR-0009 rev. 2). */
const LEAD_SEES_ALL: Record<ScopedModule, readonly RoleName[]> = {
  leads: ['SALES'],
  proposals: ['SALES'],
  projects: ['DESIGNER'],
  complaints: [],
};

export interface Scoped {
  role: RoleName;
  isLead?: boolean | undefined;
}

export function scopeFor(actor: Scoped, module: ScopedModule): Scope {
  if (SEES_ALL[module].includes(actor.role)) return 'all';
  if (actor.isLead && LEAD_SEES_ALL[module].includes(actor.role)) return 'all';
  return 'assigned';
}
