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
  PRODUCTION_LISTS: 'Upload the cut list, hardware BOQ, appliances list and stone list.',
  MATERIAL: 'Buy and receive everything on the lists.',
  FACTORY: 'Pasting → cutting → edge binding → boring → packing.',
  PAYMENT: 'Record the payment that clears this job for dispatch.',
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
