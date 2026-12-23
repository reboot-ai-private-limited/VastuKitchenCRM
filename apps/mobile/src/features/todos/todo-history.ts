/**
 * Pure wording and ordering for to-do history lines (the project chat and inside a to-do).
 * No React Native imports, so it can be unit tested. Mirrors apps/web/lib/project-activity.ts.
 */
import type { ProjectActivityDto, ProjectActivityType, TodoCommentDto } from '@vastu/contracts';
import { addDays, businessDate, formatDay } from '@/lib/format';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
/** `14 Dec` from a `YYYY-MM-DD` business date (the year only clutters a chat line). */
const day = (v: unknown): string | null => {
  const d = str(v);
  return d ? formatDay(d).replace(/ \d{4}$/, '') : null;
};
const list = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The specifics of a to-do line: who was assigned, which dates, how many files. Null when none. */
export function activityDetail(a: ProjectActivityDto): string | null {
  if (a.type === 'TODO_STATUS') return str(a.data['status']);
  const d = a.data;
  switch (a.type) {
    case 'TODO_CREATED': {
      const to = strs(d['assigneeNames']);
      const due = day(d['dueOn']);
      const parts = [to.length ? `for ${list(to)}` : null, due ? `due ${due}` : null];
      return parts.filter(Boolean).join(', ') || null;
    }
    case 'TODO_ASSIGNED': {
      const added = strs(d['addedNames']);
      const removed = strs(d['removedNames']);
      const parts = [
        added.length ? `added ${list(added)}` : null,
        removed.length ? `removed ${list(removed)}` : null,
      ];
      return parts.filter(Boolean).join('; ') || null;
    }
    case 'TODO_DUE_CHANGED': {
      const from = day(d['from']);
      const to = day(d['to']);
      if (!to) return from ? `removed the date (was ${from})` : 'removed the date';
      return from ? `${from} → ${to}` : `set to ${to}`;
    }
    case 'TODO_FILES_ADDED': {
      const n = typeof d['count'] === 'number' ? d['count'] : (a.files?.length ?? 0);
      return n === 1 ? '1 file' : `${n} files`;
    }
    case 'EARLY_DELIVERY':
      return str(d['number']);
    default:
      return null;
  }
}

/** Inside a to-do the title is already on screen, so the short wording. */
const IN_TODO: Partial<Record<ProjectActivityType, string>> = {
  TODO_CREATED: 'added this to-do',
  TODO_ASSIGNED: 'changed who it is assigned to',
  TODO_DUE_CHANGED: 'changed the due date',
  TODO_COMPLETED: 'marked it done',
  TODO_REOPENED: 'reopened it',
  TODO_OPENED: 'is ready to start',
  TODO_OVERRIDDEN: 'started it early',
  TODO_SKIPPED: 'marked it not needed',
  TODO_STATUS: 'changed the status',
  TODO_FILES_ADDED: 'added',
  TODO_CLEARED: 'cleared it with money due',
  EARLY_DELIVERY: 'delivered before Dispatch',
};

/** "Asha changed the due date: 14 Dec → 18 Dec (material late)". */
export function describeTodoLine(a: ProjectActivityDto): { who: string; what: string } {
  const auto = str(a.data['auto']);
  const who =
    a.type === 'TODO_OPENED'
      ? 'It'
      : (a.actor?.name ??
        (auto === 'DESIGN' ? 'Design approval' : auto === 'PAYMENT' ? 'Payments' : 'Someone'));
  const verb =
    auto === 'DESIGN' && a.type === 'TODO_COMPLETED'
      ? 'ticked it'
      : auto === 'PAYMENT' && a.type === 'TODO_COMPLETED'
        ? 'ticked it: enough was received'
        : auto === 'PAYMENT' && a.type === 'TODO_REOPENED'
          ? 'reopened it: a receipt was removed'
          : (IN_TODO[a.type] ?? 'changed it');
  const detail = activityDetail(a);
  const reason = str(a.data['reason']);
  const what = detail ? `${verb}${a.type === 'TODO_FILES_ADDED' ? ' ' : ': '}${detail}` : verb;
  return { who, what: reason ? `${what} (${reason})` : what };
}

/** "Today", "Yesterday", else "5 Dec" — in the business timezone. */
export function historyDayLabel(at: string, now: Date = new Date()): string {
  const d = businessDate(at);
  const today = businessDate(now);
  if (d === today) return 'Today';
  if (d === addDays(today, -1)) return 'Yesterday';
  return formatDay(d).replace(/ \d{4}$/, '');
}

export type TodoStreamItem =
  | { kind: 'comment'; key: string; at: string; comment: TodoCommentDto }
  | { kind: 'line'; key: string; at: string; line: ProjectActivityDto }
  | { kind: 'day'; key: string; at: string; label: string };

/**
 * Comments and the to-do's history in one stream, oldest first, with a day marker wherever the
 * day changes (the first item always gets one).
 */
export function mergeTodoStream(
  comments: TodoCommentDto[],
  history: ProjectActivityDto[],
  now: Date = new Date(),
): TodoStreamItem[] {
  const items: Exclude<TodoStreamItem, { kind: 'day' }>[] = [
    ...comments.map((c) => ({ kind: 'comment' as const, key: `c:${c.id}`, at: c.createdAt, comment: c })),
    ...history.map((l) => ({ kind: 'line' as const, key: `a:${l.id}`, at: l.at, line: l })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: TodoStreamItem[] = [];
  let last: string | null = null;
  for (const it of items) {
    const label = historyDayLabel(it.at, now);
    if (label !== last) {
      out.push({ kind: 'day', key: `d:${it.at}`, at: it.at, label });
      last = label;
    }
    out.push(it);
  }
  return out;
}
