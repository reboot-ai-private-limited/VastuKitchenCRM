import { formatEntry, type UnitChoice } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';

/** Says on every screen, print and phone what was typed and what the price is for. */
export function unitNote(
  l: { quantity: number; per?: number | undefined; perName?: string | null | undefined; entry?: UnitChoice | null | undefined },
  unit: string | null | undefined,
): string {
  const typed = l.entry ? ` · ${formatEntry(l.quantity, l.entry, unit)}` : '';
  const per = l.per && l.per !== 1 ? ` · price per ${l.perName ?? 'pack'} of ${l.per}` : '';
  return `${typed}${per}`;
}

/**
 * The unit to keep on a line. A screen that does not send one (an older app) keeps it while the
 * quantity is unchanged. A new one must be a unit this product really offers.
 */
export function entryFor(
  sent: UnitChoice | null | undefined,
  was: { quantity: number; entry?: UnitChoice | null | undefined } | undefined,
  quantity: number,
  choices: UnitChoice[],
): UnitChoice | null {
  if (sent === undefined) return was && was.quantity === quantity ? (was.entry ?? null) : null;
  if (!sent) return null;
  const same = (c: UnitChoice | null | undefined) => !!c && c.name === sent.name && Math.abs(c.size - sent.size) < 1e-9;
  if (!same(was?.entry) && !choices.some(same)) throw AppError.badRequest(`${sent.name} is not a unit this product can be ordered in.`);
  return { name: sent.name, size: sent.size };
}
