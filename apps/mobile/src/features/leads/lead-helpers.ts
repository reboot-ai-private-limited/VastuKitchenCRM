/** Pure lead rules for the phone. No React Native imports, so they can be unit tested. */
import type {
  AppConfigDto,
  LeadStatus,
  LeadTeamPart,
  LeadWorkKind,
  PermissionRow,
  RoleName,
} from '@vastu/contracts';

/** The statuses a department may set; null means any (the server checks the same list). */
export function statusesFor(role: RoleName | undefined): LeadStatus[] | null {
  switch (role) {
    case 'DESIGNER':
      return [
        'MEASUREMENT_SCHEDULED',
        'MEASUREMENT_DONE',
        'DESIGN_IN_PROGRESS',
        'DESIGN_DONE',
        'DESIGN_ESTIMATE_SCHEDULED',
        'DESIGN_ESTIMATE_DONE',
      ];
    case 'ESTIMATION':
      return ['DESIGN_DONE', 'DESIGN_ESTIMATE_SCHEDULED', 'DESIGN_ESTIMATE_DONE'];
    case 'MEASUREMENT':
      return ['MEASUREMENT_SCHEDULED', 'MEASUREMENT_DONE'];
    default:
      return null;
  }
}

export const mayChangeStatus = (role: RoleName | undefined): boolean =>
  role !== 'MEASUREMENT' && role !== 'DESIGNER' && (role === 'ADMIN' || role === 'SALES' || statusesFor(role) !== null);

const PARTS: LeadTeamPart[] = ['MEASUREMENT', 'DESIGN', 'ESTIMATE', 'OTHER'];
const DEPARTMENT: Record<LeadWorkKind, RoleName> = {
  MEASUREMENT: 'MEASUREMENT',
  DESIGN: 'DESIGNER',
  ESTIMATE: 'ESTIMATION',
};

const staffsEverything = (role: RoleName | undefined, isLead: boolean, isOwner: boolean) =>
  role === 'ADMIN' || isOwner || (role === 'SALES' && isLead);

/** Which parts this person may add people to. */
export function manageableParts(
  role: RoleName | undefined,
  isLead: boolean,
  isOwner: boolean,
): LeadTeamPart[] {
  if (staffsEverything(role, isLead, isOwner)) return PARTS;
  return isLead ? PARTS.filter((p) => p !== 'OTHER' && DEPARTMENT[p] === role) : [];
}

export const mayRemoveMember = (
  role: RoleName | undefined,
  isLead: boolean,
  isOwner: boolean,
  memberRole: string,
): boolean => staffsEverything(role, isLead, isOwner) || (isLead && role === memberRole);

export const mayAddWork = (role: RoleName | undefined, kind: LeadWorkKind): boolean =>
  (kind === 'MEASUREMENT' && !!role && role !== 'DESIGNER' && role !== 'WORKER' && role !== 'CUSTOMER') ||
  role === 'ADMIN' || role === 'SALES' || role === DEPARTMENT[kind];

export const mayMarkFinal = (
  role: RoleName | undefined,
  isLead: boolean,
  kind: LeadWorkKind,
  /** Is this the lead's sales person? */
  isOwner = false,
): boolean =>
  role === 'ADMIN' ||
  (role === 'SALES' && (isLead || isOwner)) ||
  (isLead && role === DEPARTMENT[kind]);

const VISIT_ROLES: RoleName[] = ['SALES', 'DESIGNER', 'ESTIMATION', 'TECHNICIAN', 'MEASUREMENT'];

export function mayLogVisit(role: RoleName | undefined, perms: PermissionRow | undefined): boolean {
  if (!role || role === 'CUSTOMER' || role === 'MEASUREMENT' || role === 'DESIGNER') return false;
  if (role === 'ADMIN') return true;
  return perms ? perms.visits?.level === 'EDIT' : VISIT_ROLES.includes(role);
}

export type DateKind = 'followUp' | 'measurement' | 'estimate';

/** The statuses the server refuses without a date. */
export function dateKind(status: LeadStatus): DateKind | null {
  if (status === 'FOLLOW_UP') return 'followUp';
  if (status === 'MEASUREMENT_SCHEDULED') return 'measurement';
  if (status === 'DESIGN_ESTIMATE_SCHEDULED') return 'estimate';
  return null;
}

export interface StatusForm {
  /** The note, or the reason when the status is LOST. */
  note: string;
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM`, 24 hour. Only a measurement has a time. */
  time: string;
  nextAction: string;
  measurerId: string | null;
}

export interface StatusBody {
  status: LeadStatus;
  note?: string;
  lostReason?: string;
  followUpAt?: string;
  nextAction?: string;
  scheduledAt?: string;
  measurerId?: string;
}

const isDay = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  // Rejects days that roll over, such as 30 February.
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

const isTime = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** India is a fixed UTC+5:30, so shifting the instant gives its date and time there. */
const india = (iso: string): string => new Date(Date.parse(iso) + 330 * 60_000).toISOString();

/** What the lead already holds, to start the form from when the same status is picked again. */
export interface CurrentStatus {
  status: LeadStatus;
  nextFollowUpAt: string | null;
  measurementAt: string | null;
  estimateAt: string | null;
  lostReason: string | null;
  nextAction: string | null;
}

const dateOf = (lead: CurrentStatus): string | null => {
  const kind = dateKind(lead.status);
  if (kind === 'followUp') return lead.nextFollowUpAt;
  if (kind === 'measurement') return lead.measurementAt;
  return kind === 'estimate' ? lead.estimateAt : null;
};

export function initialForm(lead: CurrentStatus, target: LeadStatus): StatusForm {
  const same = lead.status === target;
  const at = same ? dateOf(lead) : null;
  return {
    note: same && target === 'LOST' ? (lead.lostReason ?? '') : '',
    date: at ? india(at).slice(0, 10) : '',
    time: at && target === 'MEASUREMENT_SCHEDULED' ? india(at).slice(11, 16) : '11:00',
    nextAction: same && target === 'FOLLOW_UP' ? (lead.nextAction ?? '') : '',
    measurerId: null,
  };
}

/** An India date and time as an ISO instant, whatever zone the phone is set to. */
const indiaInstant = (day: string, time: string): string =>
  new Date(`${day}T${time}:00+05:30`).toISOString();

export function statusBody(
  status: LeadStatus,
  form: StatusForm,
  today: string,
  /** Given when the lead may already be in `status`. */
  lead?: CurrentStatus,
): { body: StatusBody } | { error: string } {
  const kind = dateKind(status);
  const date = form.date.trim();
  const time = form.time.trim();
  const same = lead?.status === status;
  const start = same ? initialForm(lead, status) : null;
  // A date left as it was keeps its exact instant, even a past one.
  const kept =
    same && kind && date === start!.date && (kind !== 'measurement' || time === start!.time)
      ? dateOf(lead)
      : null;
  if (same) {
    const changed =
      (kind && !kept) ||
      form.note.trim() !== start!.note ||
      !!form.measurerId ||
      (kind === 'followUp' &&
        !!form.nextAction.trim() &&
        form.nextAction.trim() !== start!.nextAction);
    if (!changed) return { error: kind ? 'Choose a new date or add a note.' : 'Add a note first.' };
  }
  if (kind && !kept) {
    if (!date) return { error: 'Choose the date.' };
    if (!isDay(date)) return { error: 'Enter the date as YYYY-MM-DD.' };
    if (date < today) return { error: 'That date has passed.' };
    if (kind === 'measurement' && !isTime(time)) return { error: 'Enter the time as HH:MM, like 14:30.' };
  }

  const text = form.note.trim();
  const nextAction = form.nextAction.trim();
  const body: StatusBody = { status };
  if (text) body[status === 'LOST' ? 'lostReason' : 'note'] = text;
  if (kind === 'followUp') {
    body.followUpAt = kept ?? indiaInstant(date, '09:00');
    if (nextAction) body.nextAction = nextAction;
  }
  if (kind === 'measurement') {
    body.scheduledAt = kept ?? indiaInstant(date, time);
    if (form.measurerId) body.measurerId = form.measurerId;
  }
  if (kind === 'estimate') body.scheduledAt = kept ?? indiaInstant(date, '09:00');
  return { body };
}

/** Match on name or role. The chosen person stays listed, so a search never hides the choice. */
export function searchPeople<T extends { id: string; name: string; role: string }>(
  people: T[],
  search: string,
  chosen: string | null,
): T[] {
  const q = search.trim().toLowerCase();
  if (!q) return people;
  return people.filter(
    (p) => p.id === chosen || p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q),
  );
}

export type FeatureState ='on' | 'coming_soon' | 'off';

/** A server that says nothing about a feature has it on. */
export const callLogging = (features: AppConfigDto['features'] | undefined): FeatureState =>
  features?.callLogging ?? 'on';
