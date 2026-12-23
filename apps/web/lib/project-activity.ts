import type { ProjectActivityDto, ProjectActivityType } from '@vastu/contracts';
import { formatDate } from './format';

const VERB: Record<ProjectActivityType, string> = {
  TODO_CREATED: 'added a to-do',
  TODO_ASSIGNED: 'assigned a to-do',
  TODO_DUE_CHANGED: 'changed a due date',
  TODO_COMPLETED: 'completed a to-do',
  TODO_REOPENED: 'reopened a to-do',
  TODO_OPENED: 'is ready to start',
  TODO_OVERRIDDEN: 'started a to-do early',
  TODO_SKIPPED: 'marked a to-do not needed',
  TODO_STATUS: 'changed a status',
  TODO_FILES_ADDED: 'added files to a to-do',
  TODO_MEASUREMENT: 'updated a measurement',
  GATE_PASS: 'updated a gate pass',
  EARLY_DELIVERY: 'delivered before Dispatch',
  TODO_CLEARED: 'cleared a payment with money due',
  FILE_ADDED: 'added a file',
  FILE_SHARED: 'shared a file with the client',
  FILES_SAVED: 'saved files to Docs',
  COMPLAINT_RAISED: 'raised a complaint',
  COMPLAINT_ASSIGNED: 'assigned a complaint',
  COMPLAINT_RESOLVED: 'resolved a complaint',
  COMPLAINT_REOPENED: 'reopened a complaint',
  COMPLAINT_CLOSED: 'closed a complaint',
  OPS_STARTED: 'sent the project to production',
  OPS_STAGE_DONE: 'completed a production stage',
  OPS_FORECAST_CHANGED: 'moved a forecast date',
  OPS_ITEM_DONE: 'ticked off',
  OPS_REQUIREMENT_RAISED: 'raised an additional requirement',
  OPS_REQUIREMENT_RESOLVED: 'resolved an additional requirement',
  REVIEW_LINK_SHARED: 'sent the Google review link',
  REVIEW_DONE: 'marked the Google review done',
  REVIEW_WAIVED: 'allowed handover without a review',
  HANDED_OVER: 'handed the project over',
};

/** `data` is loosely typed by the API: take the first readable title-ish field and never throw. */
const KEYS = ['todoTitle', 'title', 'fileName', 'name', 'description', 'label'] as const;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const day = (v: unknown): string | null => {
  const d = str(v);
  // `YYYY-MM-DD` business dates: read at noon so no timezone moves the day.
  return d ? formatDate(`${d}T12:00:00`) : null;
};
const list = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The specifics of a to-do line: who was assigned, which dates, how many files. Null when there are none. */
export function activityDetail(a: ProjectActivityDto): string | null {
  const d = a.data;
  switch (a.type) {
    case 'REVIEW_LINK_SHARED':
      return d['via'] === 'WHATSAPP'
        ? 'on WhatsApp'
        : d['via'] === 'LINK'
          ? 'link copied'
          : 'message copied';
    case 'REVIEW_WAIVED':
      return str(d['reason']);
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
    case 'EARLY_DELIVERY':
      return [str(d['number']), str(d['reason'])].filter(Boolean).join(': ') || null;
    case 'TODO_STATUS':
      return typeof d['status'] === 'string' ? d['status'] : null;
    case 'TODO_FILES_ADDED': {
      const n = typeof d['count'] === 'number' ? d['count'] : (a.files?.length ?? 0);
      return n === 1 ? '1 file' : `${n} files`;
    }
    case 'TODO_MEASUREMENT': {
      const what = {
        added: 'added',
        removed: 'removed',
        final: 'marked final',
        unfinal: 'no longer final',
      };
      const done = what[d['what'] as keyof typeof what];
      const name = str(d['name']);
      return done && name ? `${done} "${name}"` : null;
    }
    case 'GATE_PASS': {
      const what = {
        made: 'made',
        gone_out: 'gone out',
        cancelled: 'cancelled',
      };
      const done = what[d['what'] as keyof typeof what];
      if (!done) return null;
      const number = str(d['number']);
      return `${number ? `${number} ` : ''}${done}${str(d['detail']) ? `: ${str(d['detail'])}` : ''}`;
    }
    default:
      return null;
  }
}

/**
 * A line inside the to-do itself, where the title is already on screen: "Asha moved the due date:
 * 14 Dec → 18 Dec".
 */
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
  TODO_MEASUREMENT: 'updated a measurement',
  GATE_PASS: 'gate pass',
  EARLY_DELIVERY: 'delivered before Dispatch',
};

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
          : (IN_TODO[a.type] ?? (VERB[a.type] || 'changed it'));
  const detail = activityDetail(a);
  return {
    who,
    what: detail ? `${verb}${a.type === 'TODO_FILES_ADDED' ? ' ' : ': '}${detail}` : verb,
  };
}

export function describeProjectActivity(a: ProjectActivityDto): {
  who: string;
  what: string;
  subject: string | null;
} {
  const subject =
    KEYS.map((k) => a.data[k]).find((v): v is string => typeof v === 'string' && v.trim() !== '') ??
    null;
  return {
    // A to-do opens by itself, when the work before it is done.
    who:
      a.type === 'TODO_OPENED'
        ? 'Next step'
        : (a.actor?.name ?? (a.data['auto'] === 'DESIGN' ? 'Design approval' : 'Someone')),
    what: VERB[a.type] ?? 'did something',
    subject: subject && subject.length > 90 ? `${subject.slice(0, 90)}…` : subject,
  };
}
