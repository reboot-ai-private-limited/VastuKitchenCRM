/** Pure stock rules for the phone. No React Native imports, so they can be unit tested. */
import type {
  PermissionRow,
  RoleName,
  StockLevel,
  StockMovementType,
  StockUnit,
} from '@vastu/contracts';
import type { Tone } from '@/constants/theme';

export interface StockAccess {
  view: boolean;
  edit: boolean;
}

const NO_ACCESS: StockAccess = { view: false, edit: false };

/**
 * From the person's `/access/me` row. While it loads (or if it fails) the default roles decide, so
 * the menu does not flicker; the server still refuses anything the person may not do.
 */
export function stockAccess(
  role: RoleName | undefined,
  perms: PermissionRow | undefined,
): StockAccess {
  if (!role || role === 'CUSTOMER') return NO_ACCESS;
  if (role === 'ADMIN') return { view: true, edit: true };
  if (!perms) return role === 'OFFICE' ? { view: true, edit: true } : NO_ACCESS;
  const level = perms.stocks?.level ?? 'NONE';
  return { view: level !== 'NONE', edit: level === 'EDIT' };
}

export const LEVEL_META: Record<StockLevel, { label: string; tone: Tone }> = {
  OK: { label: 'OK', tone: 'success' },
  LOW: { label: 'Low', tone: 'warning' },
  OUT: { label: 'Out of stock', tone: 'danger' },
};

export const MOVEMENT_META: Record<
  StockMovementType,
  { label: string; field: string; save: string; tone: Tone }
> = {
  IN: { label: 'Stock in', field: 'How much came in?', save: 'Save stock in', tone: 'success' },
  OUT: { label: 'Stock out', field: 'How much went out?', save: 'Save stock out', tone: 'danger' },
  ADJUST: {
    label: 'Recount',
    field: 'What is the counted total?',
    save: 'Save count',
    tone: 'info',
  },
};

const MAX_QTY = 1_000_000;

/** Quantities are decimals; this hides floating point tails such as 0.30000000000000004. */
const tidy = (n: number): number => Math.round(n * 1000) / 1000;

export const formatQty = (n: number): string => String(tidy(n));

export const withUnit = (n: number, unit: StockUnit): string => `${formatQty(n)} ${unit}`;

/** A typed quantity, or null when it is not a number the server accepts. */
export function parseQty(text: string): number | null {
  const t = text.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return n <= MAX_QTY ? n : null;
}

/** The − and + buttons beside the quantity box. */
export function stepQty(text: string, delta: 1 | -1): string {
  const next = (parseQty(text) ?? 0) + delta;
  return formatQty(Math.min(MAX_QTY, Math.max(0, next)));
}

/** `ADJUST` carries the new counted total; `IN` and `OUT` the amount moved. */
export function balanceAfter(type: StockMovementType, current: number, qty: number): number {
  if (type === 'ADJUST') return qty;
  return tidy(type === 'IN' ? current + qty : current - qty);
}

export function movementProblem(
  type: StockMovementType,
  current: number,
  qty: number,
  unit: StockUnit,
): string | null {
  if (type !== 'ADJUST' && qty <= 0) return 'Enter more than zero.';
  if (type === 'OUT' && qty > current) return `Only ${withUnit(current, unit)} in stock.`;
  return null;
}

/** A history line: the server stores IN and OUT as positive, and a recount as the difference. */
export function signedQty(type: StockMovementType, quantity: number): string {
  const value = type === 'OUT' ? -quantity : quantity;
  if (value === 0) return '0';
  return `${value > 0 ? '+' : '−'}${formatQty(Math.abs(value))}`;
}

export interface ItemFormValues {
  name: string;
  minLevel: string;
  rate: string;
  openingQuantity: string;
}

/** The first thing wrong with the add / edit form. Empty number boxes are allowed. */
export function itemFormProblem(v: ItemFormValues): string | null {
  if (!v.name.trim()) return 'Enter the item name.';
  if (v.minLevel.trim() && parseQty(v.minLevel) === null) return 'Low stock level must be a number.';
  if (v.rate.trim() && !/^\d{1,9}$/.test(v.rate.trim())) return 'Rate must be whole rupees.';
  if (v.openingQuantity.trim() && parseQty(v.openingQuantity) === null) {
    return 'Opening quantity must be a number.';
  }
  return null;
}
