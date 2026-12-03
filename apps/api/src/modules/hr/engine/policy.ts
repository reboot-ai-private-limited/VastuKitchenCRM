/**
 * Which version of an HR policy applies to someone on a date.
 *
 * A version has a scope and a start date and holds until the next version in the same scope
 * starts. The most specific scope with a version in force wins:
 *
 *   EMPLOYEE  >  DESIGNATION  >  ROLE  >  EMPLOYMENT_TYPE  >  ORG  >  the built-in default
 *
 * So "every Sunday off" for the org, "plus 1st and 3rd Saturday from 28 Oct" for one role, and a
 * one-off arrangement for one person all coexist, and payroll for a past month still sees the
 * rules that applied then.
 */

export type ScopeLevel = 'ORG' | 'EMPLOYMENT_TYPE' | 'ROLE' | 'DESIGNATION' | 'EMPLOYEE';

export const SCOPE_PRECEDENCE: readonly ScopeLevel[] = ['EMPLOYEE', 'DESIGNATION', 'ROLE', 'EMPLOYMENT_TYPE', 'ORG'];

export interface PolicyVersion<P> {
  scope: { level: ScopeLevel; ref: string | null };
  /** `YYYY-MM-DD`, inclusive. */
  effectiveFrom: string;
  payload: P;
}

/** Who the policy is being resolved for. Leave a field out to skip that scope. */
export interface PolicySubject {
  employeeId?: string | undefined;
  designation?: string | null | undefined;
  role?: string | undefined;
  employmentType?: string | undefined;
}

export interface Resolved<P> {
  payload: P;
  /** The version used, or null when the default applied. */
  version: PolicyVersion<P> | null;
}

function refFor(level: ScopeLevel, who: PolicySubject): string | null | undefined {
  switch (level) {
    case 'ORG':
      return null;
    case 'EMPLOYMENT_TYPE':
      return who.employmentType;
    case 'ROLE':
      return who.role;
    case 'DESIGNATION':
      return who.designation ?? undefined;
    case 'EMPLOYEE':
      return who.employeeId;
  }
}

/** The version of one scope in force on `date`: the latest that started on or before it. */
export function versionOn<P>(
  versions: readonly PolicyVersion<P>[],
  date: string,
  level: ScopeLevel,
  ref: string | null,
): PolicyVersion<P> | null {
  let best: PolicyVersion<P> | null = null;
  for (const v of versions) {
    if (v.scope.level !== level || v.scope.ref !== ref || v.effectiveFrom > date) continue;
    if (!best || v.effectiveFrom > best.effectiveFrom) best = v;
  }
  return best;
}

export function resolvePolicy<P>(
  versions: readonly PolicyVersion<P>[],
  fallback: P,
  date: string,
  who: PolicySubject = {},
): Resolved<P> {
  for (const level of SCOPE_PRECEDENCE) {
    const ref = refFor(level, who);
    if (ref === undefined) continue;
    const v = versionOn(versions, date, level, ref);
    if (v) return { payload: v.payload, version: v };
  }
  return { payload: fallback, version: null };
}

export interface Explained<P> extends Resolved<P> {
  /** Every scope looked at, most specific first, and whether it had a version in force. */
  chain: Array<{ level: ScopeLevel; ref: string | null; effectiveFrom: string | null; won: boolean }>;
}

/** Like `resolvePolicy`, but also says which scopes were looked at and which one decided. */
export function explainPolicy<P>(versions: readonly PolicyVersion<P>[], fallback: P, date: string, who: PolicySubject = {}): Explained<P> {
  const chain: Explained<P>['chain'] = [];
  let found: PolicyVersion<P> | null = null;
  for (const level of SCOPE_PRECEDENCE) {
    const ref = refFor(level, who);
    if (ref === undefined) continue; // this person has nothing at that level (e.g. no designation)
    const v = versionOn(versions, date, level, ref);
    const won = !!v && !found;
    if (won) found = v;
    chain.push({ level, ref, effectiveFrom: v?.effectiveFrom ?? null, won });
  }
  return { payload: found ? found.payload : fallback, version: found, chain };
}

/** Structural equality for JSON-like payloads ("Changed from default"). Key order does not matter. */
export function samePayload(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => samePayload((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
