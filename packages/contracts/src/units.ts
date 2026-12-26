import { z } from 'zod';

/* Units come in families that convert into each other; packs are per product ("Box = 400").
   Stock is always kept in the product's own unit: these only change how a quantity is typed. */

export const UNIT_FAMILIES = ['LENGTH', 'WEIGHT', 'VOLUME'] as const;
export const unitFamilySchema = z.enum(UNIT_FAMILIES);
export type UnitFamily = z.infer<typeof unitFamilySchema>;
export const UNIT_FAMILY_LABEL: Record<UnitFamily, string> = { LENGTH: 'Length', WEIGHT: 'Weight', VOLUME: 'Volume' };
/** What a unit's `factor` counts. */
export const UNIT_FAMILY_BASE: Record<UnitFamily, string> = { LENGTH: 'mm', WEIGHT: 'g', VOLUME: 'ml' };

/** A unit a quantity can be typed in; `size` is how many stock units one of it is. */
export const unitChoiceSchema = z.object({ name: z.string(), size: z.number().positive() });
export type UnitChoice = z.infer<typeof unitChoiceSchema>;

export interface FamilyUnit {
  id: string;
  name: string;
  shortName?: string | null | undefined;
  family?: UnitFamily | null | undefined;
  factor?: number | null | undefined;
}

export const unitAbbr = (u: { name: string; shortName?: string | null | undefined }) => u.shortName || u.name;

/** Quantities keep three decimals, so a unit smaller than that of the stock unit cannot be typed. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const SMALLEST = 0.001;

export const toStock = (quantity: number, size: number): number => round3(quantity * size);
export const fromStock = (stock: number, size: number): number => round3(stock / size);

/** The other units of the stock unit's family, then the product's own packs. */
export function unitChoices(
  stock: FamilyUnit | null | undefined,
  units: readonly FamilyUnit[],
  packs: readonly UnitChoice[] = [],
): UnitChoice[] {
  const family: UnitChoice[] =
    stock?.family && stock.factor
      ? units
          .filter((u) => u.id !== stock.id && u.family === stock.family && !!u.factor)
          .map((u) => ({ name: unitAbbr(u), size: u.factor! / stock.factor! }))
          .filter((c) => c.size >= SMALLEST)
          .sort((a, b) => a.size - b.size)
      : [];
  return [...family, ...packs.map(({ name, size }) => ({ name, size }))];
}

/** "10 ft (3.048 m)": what was typed, with what it comes to in stock. */
export const formatEntry = (quantity: number, entry: UnitChoice, stockUnit: string | null | undefined): string =>
  `${fromStock(quantity, entry.size)} ${entry.name} (${round3(quantity)} ${stockUnit ?? ''})`.replace(' )', ')');

/** "2 × Box + 200", counted in the largest pack; null when there is not one whole pack. */
export const formatPacks = (quantity: number, packs: readonly UnitChoice[] | null | undefined): string | null => {
  const pack = [...(packs ?? [])].filter((p) => p.size > 1 && quantity >= p.size).sort((a, b) => b.size - a.size)[0];
  if (!pack) return null;
  const whole = Math.floor(round3(quantity / pack.size));
  const rest = round3(quantity - whole * pack.size);
  return `${whole} × ${pack.name}${rest ? ` + ${rest}` : ''}`;
};
