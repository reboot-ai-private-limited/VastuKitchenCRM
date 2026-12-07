/** Pure to-do rules for the phone. No React Native imports, so they can be unit tested. */
import { ROLE_LABEL } from '../../constants/roles';
import type { PermissionRow, RoleName, TodoDto } from '@vastu/contracts';

/** The one thing you can do to a to-do from its row. */
export type CardAction = 'done' | 'reopen' | 'waiting' | 'payment' | 'upload';

export function cardAction(todo: TodoDto, isDone: boolean): CardAction {
  if (isDone) return 'reopen';
  const s = todo.system;
  if (s?.locked) return 'waiting';
  if (s && s.paymentPercent !== null) return 'payment';
  if (s?.needsFile && todo.files.length === 0) return 'upload';
  return 'done';
}

export type TodoFilter = 'all' | 'production' | 'other';

export interface TodoGroups {
  ready: TodoDto[];
  waiting: TodoDto[];
  done: TodoDto[];
  /** Extra requirements have their own section. */
  extras: TodoDto[];
}

export function groupTodos(todos: TodoDto[], filter: TodoFilter): TodoGroups {
  const groups: TodoGroups = { ready: [], waiting: [], done: [], extras: [] };
  for (const t of todos) {
    if (t.siteRequirement) {
      if (filter !== 'production') groups.extras.push(t);
      continue;
    }
    if (filter === 'production' && !t.system) continue;
    if (filter === 'other' && t.system) continue;
    if (t.completed) groups.done.push(t);
    else if (t.system?.locked) groups.waiting.push(t);
    else groups.ready.push(t);
  }
  return groups;
}

export function productionCount(todos: TodoDto[]): { done: number; total: number } {
  const production = todos.filter((t) => t.system);
  return { done: production.filter((t) => t.completed).length, total: production.length };
}

/** The server wants a reason to move a due date a master-list to-do already has. */
export const needsDueReason = (todo: TodoDto, nextDue: string): boolean =>
  !!todo.system && !!todo.dueOn && nextDue !== todo.dueOn;

/**
 * A person in a to-do's people picker. Dispatch / Installation added before payment is cleared can
 * be chosen; they are told once they join.
 */
export function pickerName(
  m: { id: string; name: string; role?: string; waiting?: boolean },
  meId?: string | null,
): string {
  const team = m.role ? ((ROLE_LABEL as Record<string, string>)[m.role] ?? m.role) : null;
  const who = [team, m.id === meId ? 'You' : null].filter(Boolean).join(', ');
  const name = who ? `${m.name} (${who})` : m.name;
  return m.waiting ? `${name} · joins after payment` : name;
}

/** Search by name or team. */
export const matchesPerson = (m: { name: string; role?: string }, query: string): boolean =>
  pickerName({ id: '', ...m }).toLowerCase().includes(query.trim().toLowerCase());

/** Whole positive rupees; commas and spaces are fine. */
export function parseRupees(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  if (!/^\d{1,9}$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= 100_000_000 ? n : null;
}

/** May record money: from the permissions row, with the default roles until it has loaded. */
export function mayRecordPayments(
  role: RoleName | undefined,
  perms: PermissionRow | undefined,
): boolean {
  if (role === 'ADMIN') return true;
  if (!perms) return role === 'ACCOUNTS';
  return perms.payments?.level === 'EDIT';
}
