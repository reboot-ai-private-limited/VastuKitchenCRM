import type { RoleName } from '@vastu/contracts';
import { individualPermission, permission } from './permissions.js';

/**
 * Whether a list/get sees every record of a module or only those assigned to the caller. The ONE
 * place this is decided — use cases call it instead of branching on role names (ADR-0009). The
 * scope (OWN / ALL) comes from the roles & permissions matrix the Admin edits.
 */
export type Scope = 'all' | 'assigned';
export type ScopedModule = 'leads' | 'proposals' | 'projects' | 'complaints' | 'whatsapp';

/** A team leader / department head sees their whole department's records (ADR-0009 rev. 2). */
const LEAD_SEES_ALL: Record<ScopedModule, readonly RoleName[]> = {
  leads: ['SALES'],
  proposals: ['SALES'],
  projects: ['DESIGNER'],
  complaints: [],
  whatsapp: ['SALES'],
};

export interface Scoped {
  role: RoleName;
  isLead?: boolean | undefined;
}

export function scopeFor(actor: Scoped, module: ScopedModule): Scope {
  if (permission(actor.role, module).scope === 'ALL') return 'all';
  if (!individualPermission(actor.role, module) && actor.isLead && LEAD_SEES_ALL[module].includes(actor.role)) return 'all';
  return 'assigned';
}
