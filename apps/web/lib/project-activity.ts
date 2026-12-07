import type { ProjectActivityDto, ProjectActivityType } from '@vastu/contracts';

const VERB: Record<ProjectActivityType, string> = {
  TODO_CREATED: 'added a to-do',
  TODO_ASSIGNED: 'assigned a to-do',
  TODO_DUE_CHANGED: 'changed a due date',
  TODO_COMPLETED: 'completed a to-do',
  TODO_REOPENED: 'reopened a to-do',
  TODO_OPENED: 'is ready to start',
  TODO_OVERRIDDEN: 'started a to-do early',
  TODO_SKIPPED: 'marked a to-do not needed',
  FILE_ADDED: 'added a file',
  FILE_SHARED: 'shared a file with the client',
  FILES_SAVED: 'saved photos to Docs',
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
};

/** `data` is loosely typed by the API: take the first readable title-ish field and never throw. */
const KEYS = ['todoTitle', 'title', 'fileName', 'name', 'description', 'label'] as const;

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
    who: a.type === 'TODO_OPENED' ? 'Next step' : (a.actor?.name ?? 'Someone'),
    what: VERB[a.type] ?? 'did something',
    subject: subject && subject.length > 90 ? `${subject.slice(0, 90)}…` : subject,
  };
}
