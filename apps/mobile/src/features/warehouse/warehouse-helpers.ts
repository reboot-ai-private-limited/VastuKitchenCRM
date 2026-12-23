/** Pure rules for receiving and delivering on the phone. No React Native imports, so they can be tested. */
import type { PermissionRow } from '@vastu/contracts';

export interface WarehouseAccess {
  receipts: boolean;
  deliveries: boolean;
  /** Any of them: the Warehouse page is worth opening. */
  any: boolean;
}

/** From the person's row: Stocks opens everything; otherwise each job has its own section. */
export function warehouseAccess(perms: PermissionRow): WarehouseAccess {
  const edits = (s: 'stocks' | 'receipts' | 'deliveries') => perms[s].level === 'EDIT';
  const receipts = edits('stocks') || edits('receipts');
  const deliveries = edits('stocks') || edits('deliveries');
  return { receipts, deliveries, any: receipts || deliveries };
}

/** May move stock between locations (the Moves section, or Stocks, which opens everything). */
export const movesAccess = (perms: PermissionRow): boolean =>
  perms.moves.level === 'EDIT' || perms.stocks.level === 'EDIT';

export interface MoveLine {
  variantId: string;
  label: string;
  unit: string | null;
  /** Free stock at the From location when it was picked. */
  available: number;
  quantity: string;
}

/** What is wrong with a move, in plain words; null when it can be sent. */
export function moveProblem(from: string | null, to: string | null, lines: MoveLine[]): string | null {
  if (!from) return 'Pick where the stock comes from.';
  if (!to) return 'Pick where it goes.';
  if (from === to) return 'Pick two different locations.';
  if (lines.length === 0) return 'Add at least one product.';
  for (const l of lines) {
    const q = Number(l.quantity);
    if (!l.quantity.trim() || !Number.isFinite(q) || q <= 0) return `Enter how many of ${l.label}.`;
    if (q > l.available) return `Only ${l.available} of ${l.label} are free there.`;
  }
  return null;
}

export type DeliveryTone = 'success' | 'warning' | 'neutral';

/** Where a delivery stands, in the words the Dispatch team uses. */
export function deliveryState(d: {
  status: 'READY' | 'DONE' | 'CANCELLED';
  availability: 'READY' | 'PARTIAL' | 'WAITING';
}): { label: string; tone: DeliveryTone } {
  if (d.status === 'DONE') return { label: 'Delivered', tone: 'success' };
  if (d.status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral' };
  if (d.availability === 'READY') return { label: 'Ready to send', tone: 'success' };
  if (d.availability === 'PARTIAL') return { label: 'Part ready', tone: 'warning' };
  return { label: 'Waiting for stock', tone: 'warning' };
}

export interface QtyLine {
  id: string;
  /** The most that can be confirmed: what is expected (receipt) or set aside (delivery). */
  max: number;
  /** Cut lengths are sent as whole pieces. */
  whole?: boolean;
}

const tidy = (n: number) => Math.round(n * 1000) / 1000;

/** Everything arrives / leaves, until the person types less. */
export const fullQuantities = (lines: readonly QtyLine[]): Record<string, string> =>
  Object.fromEntries(lines.map((l) => [l.id, String(tidy(l.max))]));

export type Parsed =
  | { ok: true; lines: { lineId: string; quantity: number }[]; short: boolean }
  | { ok: false; problem: string };

/** The typed quantities as the server wants them, or what is wrong. */
export function parseQuantities(lines: readonly QtyLine[], typed: Record<string, string>): Parsed {
  const out: { lineId: string; quantity: number }[] = [];
  let short = false;
  for (const l of lines) {
    const text = (typed[l.id] ?? '').trim();
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(text)) return { ok: false, problem: 'Enter a number on every line.' };
    const quantity = tidy(Number(text));
    if (l.whole && !Number.isInteger(quantity)) return { ok: false, problem: 'Pieces must be whole numbers.' };
    if (quantity > l.max) return { ok: false, problem: `Not more than ${tidy(l.max)}.` };
    if (quantity < l.max) short = true;
    out.push({ lineId: l.id, quantity });
  }
  if (!out.some((l) => l.quantity > 0)) return { ok: false, problem: 'Nothing to confirm yet.' };
  return { ok: true, lines: out, short };
}

/** What the list is narrowed by; the same set for orders and returns. */
export interface ListFilters {
  search?: string | undefined;
  partyId?: string | undefined;
  projectId?: string | undefined;
  variantId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/** `a=1&b=2` of whatever has a value. */
export const queryOf = (values: Record<string, string | number | undefined>): string =>
  Object.entries(values)
    .filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

/** How many picks are on, for the Filters button. A date range counts once; search is on screen. */
export const filterCount = (f: ListFilters): number =>
  [f.partyId, f.projectId, f.variantId, f.from ?? f.to].filter(Boolean).length;

export interface ReturnLine {
  variantId: string;
  label: string;
  returnable: number;
  /** Vendor returns only: free stock per location. */
  racks: readonly { locationId: string; free: number }[];
}

export interface ReturnEntry {
  quantity: string;
  damaged: string;
  locationId: string | null;
}

export type ReturnParsed =
  | { ok: true; lines: { variantId: string; quantity: number; damaged: number; locationId: string | null }[] }
  | { ok: false; problem: string };

/** The typed return as the server wants it, or what is wrong. Empty quantity: that product stays. */
export function parseReturn(
  kind: 'CUSTOMER' | 'VENDOR',
  lines: readonly ReturnLine[],
  typed: Record<string, ReturnEntry>,
): ReturnParsed {
  const out: Extract<ReturnParsed, { ok: true }>['lines'] = [];
  const amount = (s: string) => (s.trim() === '' ? 0 : Number(s.trim().replace(',', '.')));
  for (const l of lines) {
    const e = typed[l.variantId];
    if (!e) continue;
    const quantity = amount(e.quantity);
    const damaged = kind === 'CUSTOMER' ? amount(e.damaged) : 0;
    if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(damaged) || damaged < 0) {
      return { ok: false, problem: `Check the numbers for ${l.label}.` };
    }
    if (quantity === 0) {
      if (damaged > 0) return { ok: false, problem: `Enter how many of ${l.label} came back.` };
      continue;
    }
    if (quantity > l.returnable) return { ok: false, problem: `Only ${tidy(l.returnable)} of ${l.label} can be returned.` };
    if (damaged > quantity) return { ok: false, problem: `Damaged ${l.label} cannot be more than what came back.` };
    const needsPlace = quantity > damaged;
    if (needsPlace && !e.locationId) {
      return { ok: false, problem: `Pick where ${l.label} ${kind === 'CUSTOMER' ? 'goes' : 'is taken from'}.` };
    }
    if (kind === 'VENDOR') {
      const free = l.racks.find((r) => r.locationId === e.locationId)?.free ?? 0;
      if (quantity > free) return { ok: false, problem: `Only ${tidy(free)} of ${l.label} are free there.` };
    }
    out.push({ variantId: l.variantId, quantity, damaged, locationId: needsPlace ? e.locationId : null });
  }
  return out.length ? { ok: true, lines: out } : { ok: false, problem: 'Enter what is being returned.' };
}
