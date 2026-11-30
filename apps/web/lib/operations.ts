import {
  OPS_ITEM_LABEL,
  OPS_STAGE_LABEL,
  type OpsHealth,
  type OpsMediaKind,
  type OpsStageKey,
  type PaymentMode,
  type RoleName,
} from '@vastu/contracts';

export { OPS_ITEM_LABEL, OPS_STAGE_LABEL };

/** Chip text and tone per health. Tones are the StatusBadge tones. */
export const HEALTH_META: Record<
  OpsHealth,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }
> = {
  ON_TRACK: { label: 'On track', tone: 'success' },
  AT_RISK: { label: 'At risk', tone: 'warning' },
  LATE: { label: 'Late', tone: 'danger' },
  NONE: { label: 'No date', tone: 'neutral' },
  DONE: { label: 'Done', tone: 'info' },
};

export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  OTHER: 'Other',
};

/** What each stage asks of the person working it, shown under its title. */
export const STAGE_HINT: Record<OpsStageKey, string> = {
  FINAL_ESTIMATE: 'Upload the final BOQ / costing from the approved design.',
  PRODUCTION_LISTS: 'Upload the cut list, hardware BOQ, appliances list and stone list.',
  MATERIAL: 'Buy and receive everything on the lists.',
  FACTORY: 'Pasting → cutting → edge binding → boring → packing.',
  PAYMENT: 'Record what the customer paid, then clear the job for dispatch.',
  DISPATCH: 'Load and send to site.',
  INSTALLATION: 'Fit on site. Raise anything extra the site needs below.',
  HANDOVER: 'Hand over to the customer. Needs the Final Delivery post.',
};

/** Roles that work operations (they land on the production queue after signing in). */
export const OPS_ROLES: readonly RoleName[] = [
  'PRODUCTION',
  'FACTORY',
  'DISPATCH',
  'ACCOUNTS',
  'INSTALLATION',
];

/** `2026-12-05` → `5 Dec`; with `year` when it is not this year. */
export function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** `YYYY-MM-DD` for today in the browser's calendar (the date input's own format). */
export const todayIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The media kind of a picked file, from its MIME type. */
export function mediaKindOf(file: File): OpsMediaKind {
  if (file.type.startsWith('image/')) return 'IMAGE';
  if (file.type.startsWith('video/')) return 'VIDEO';
  if (file.type.startsWith('audio/')) return 'AUDIO';
  return 'FILE';
}

/** Every forecast move needs a reason; the first date does not. */
export const needsReason = (current: string | null, next: string): boolean =>
  current !== null && current !== next;

/** What finishing each stage means, as the button and banner say it. */
export const STAGE_ACTION: Record<OpsStageKey, string> = {
  FINAL_ESTIMATE: 'Mark estimate final',
  PRODUCTION_LISTS: 'Mark lists done',
  MATERIAL: 'Mark material ready',
  FACTORY: 'Mark factory work done',
  PAYMENT: 'Clear for dispatch',
  DISPATCH: 'Mark dispatched',
  INSTALLATION: 'Mark installed',
  HANDOVER: 'Hand over',
};

/** Whole days from `a` to `b` (`YYYY-MM-DD` or ISO); positive when `b` is later. */
export function daysBetween(a: string, b: string): number {
  const d = (x: string) => Date.parse(`${x.slice(0, 10)}T00:00:00Z`);
  return Math.round((d(b) - d(a)) / 86_400_000);
}

/** "on time", "2 days late", "1 day early": a finished stage against its plan. */
export function punctuality(forecastOn: string | null, doneAt: string | null): string | null {
  if (!forecastOn || !doneAt) return null;
  const late = daysBetween(forecastOn, doneAt);
  if (late === 0) return 'on time';
  const n = Math.abs(late);
  return `${n} day${n === 1 ? '' : 's'} ${late > 0 ? 'late' : 'early'}`;
}

type StageLike = {
  key: OpsStageKey;
  status: 'LOCKED' | 'ACTIVE' | 'DONE';
  canAct: boolean;
  forecastOn: string | null;
  doneAt: string | null;
  owner: { name: string } | null;
  items: Array<{ key: keyof typeof OPS_ITEM_LABEL; done: boolean }>;
};

export type NextStep =
  | { kind: 'yours'; stage: StageLike; todo: string }
  | { kind: 'waiting'; stage: StageLike }
  | { kind: 'done'; stage: StageLike | null };

/**
 * The one thing this person should know: their own open stage and what to do in it, or which
 * stage (and whom) the job is waiting on, or that it is handed over.
 */
export function nextStep(stages: StageLike[]): NextStep {
  const active = stages.filter((s) => s.status === 'ACTIVE');
  const mine = active.find((s) => s.canAct);
  if (mine) {
    const open = mine.items.filter((i) => !i.done);
    let todo: string;
    if (open.length === 0) todo = STAGE_ACTION[mine.key];
    else if (mine.key === 'FACTORY') todo = `Tick ${OPS_ITEM_LABEL[open[0]!.key]} next`;
    else if (mine.key === 'FINAL_ESTIMATE') todo = 'Upload the final BOQ / costing';
    else
      todo =
        open.length === 1
          ? `Upload the ${OPS_ITEM_LABEL[open[0]!.key].toLowerCase()}`
          : `Upload ${open.length} lists: ${open.map((i) => OPS_ITEM_LABEL[i.key].toLowerCase()).join(', ')}`;
    if (!mine.forecastOn)
      todo = `Plan a date, then ${todo.charAt(0).toLowerCase()}${todo.slice(1)}`;
    return { kind: 'yours', stage: mine, todo };
  }
  if (active[0]) return { kind: 'waiting', stage: active[0] };
  const last = [...stages].reverse().find((s) => s.status === 'DONE') ?? null;
  return { kind: 'done', stage: last };
}
