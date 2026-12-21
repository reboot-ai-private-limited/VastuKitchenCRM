import type { Todo } from './todo.entity.js';

/** The pure rules of locked to-dos. No I/O. */

/** The master step that finishes when the design is approved. */
export const DESIGN_KEY = 'DESIGN_APPROVED';
/** The master step that finishes when everything has left on gate passes. */
export const DISPATCH_KEY = 'DISPATCH';

/**
 * Is this the project's Dispatch step? The one the Admin flagged; a project made before the flag
 * existed (or from a list with none flagged) falls back to the built-in `DISPATCH` step.
 */
export function isDispatchStep(
  todo: { system?: { key: string; dispatch?: boolean | undefined } | null },
  siblings: ReadonlyArray<{ system?: { key: string; dispatch?: boolean | undefined } | null }>,
): boolean {
  const s = todo.system;
  if (!s) return false;
  if (s.dispatch) return true;
  return s.key === DISPATCH_KEY && !siblings.some((t) => t.system?.dispatch);
}

/**
 * "Start anyway" and "Not needed": the Admin, or the team lead of the department the to-do belongs
 * to (a Factory lead for a Factory step).
 */
export const mayOverride = (
  who: { isAdmin: boolean; role?: string | undefined; isLead?: boolean | undefined },
  team: string,
): boolean => who.isAdmin || (who.isLead === true && who.role === team);

export const isLocked = (t: Todo): boolean =>
  t.system !== null && t.completedAt === null && t.system.openedAt === null;

const byKey = (todos: Todo[]) =>
  new Map(todos.flatMap((t) => (t.system ? [[t.system.key, t] as const] : [])));

/** The to-dos `todo` is still waiting for. */
export function pendingFor(todo: Todo, siblings: Todo[]): Todo[] {
  const map = byKey(siblings);
  return (todo.system?.waitsFor ?? []).flatMap((k) => {
    const dep = map.get(k);
    return dep && dep.completedAt === null ? [dep] : [];
  });
}

/** Everything that waits for `key`, directly or through others. */
export function downstreamOf(key: string, todos: Todo[]): Todo[] {
  const found = new Map<string, Todo>();
  const walk = (k: string) => {
    for (const t of todos) {
      if (t.system?.waitsFor.includes(k) && !found.has(t.id)) {
        found.set(t.id, t);
        walk(t.system.key);
      }
    }
  };
  walk(key);
  return [...found.values()];
}

/** Someone has done something on it, so reopening an earlier step must not take it away. */
export const hasWork = (t: Todo): boolean =>
  t.completedAt !== null ||
  t.commentCount > 0 ||
  t.files.length > 0 ||
  t.images.length > 0 ||
  (t.measurements?.length ?? 0) > 0;

/** A real due date never moves by itself; this only says it can no longer be met comfortably. */
export function dateAtRisk(todo: Todo, siblings: Todo[]): boolean {
  const due = todo.dueOn;
  if (!due || todo.completedAt) return false;
  return pendingFor(todo, siblings).some((dep) => dep.dueOn !== null && dep.dueOn >= due);
}

interface Person {
  id: string;
  isAdmin: boolean;
  role?: string | undefined;
  isLead?: boolean | undefined;
}
type Assigned = { assigneeIds: string[] };

/** Anyone in Measurement, whoever it is assigned to, or the Admin adds a measurement. */
export const mayAddMeasurement = (who: Person, todo: Assigned): boolean =>
  who.isAdmin || who.role === 'MEASUREMENT' || todo.assigneeIds.includes(who.id);

/** Final is for the Measurement team lead, whoever it is assigned to, or the Admin. */
export const mayMarkFinal = (who: Person, todo: Assigned): boolean =>
  who.isAdmin || (who.role === 'MEASUREMENT' && who.isLead === true) || todo.assigneeIds.includes(who.id);

/** The people doing it: Admin, the team's leader, anyone of that team, or an assignee. */
export const mayChangeStatus = (
  who: { id: string; isAdmin: boolean; role?: string | undefined },
  todo: { assigneeIds: string[]; system: { team: string } | null },
): boolean =>
  who.isAdmin || who.role === todo.system?.team || todo.assigneeIds.includes(who.id);
