/** Sizes, as typed with a unit. Feet with decimals are still read back as feet and inches. */
export const roundFeet = (n: number) => Math.round(n * 10_000) / 10_000;
const splitFeet = (feet: number): { ft: number; inch: number } => {
  const inches = Math.round(feet * 12 * 100) / 100;
  const ft = Math.floor(inches / 12);
  return { ft, inch: Math.round((inches - ft * 12) * 100) / 100 };
};

/** "8 ft", "4 ft 3 in", "9 in". */
export const formatFeet = (feet: number): string => {
  const { ft, inch } = splitFeet(feet);
  if (!inch) return `${ft} ft`;
  return ft ? `${ft} ft ${inch} in` : `${inch} in`;
};
/** The units a product's size can be typed in. */
export const SIZE_UNITS = ['mm', 'cm', 'm', 'in', 'ft'] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];
const FEET_IN: Record<SizeUnit, number> = { mm: 1 / 304.8, cm: 10 / 304.8, m: 1000 / 304.8, in: 1 / 12, ft: 1 };
/** Cut pieces are still kept in feet. A size saved before units existed is in feet. */
export const toFeet = (n: number, unit?: string | null): number => roundFeet(n * (FEET_IN[(unit ?? 'ft') as SizeUnit] ?? 1));

/** "8 × 4 ft" or "2400 × 600 × 18 mm", as typed. */
export const formatBox = (values: (number | null | undefined)[], unit?: string | null): string | null => {
  const set = values.filter((n): n is number => !!n);
  if (set.length === 0) return null;
  // Feet saved as feet and inches ("4 ft 2 in") read better that way than as 4.1667.
  if ((unit ?? 'ft') === 'ft' && set.some((n) => Math.abs(n * 100 - Math.round(n * 100)) > 1e-6)) return set.map(formatFeet).join(' × ');
  return `${set.join(' × ')} ${unit ?? 'ft'}`;
};

/** A size as staff typed it: what an order asks to be cut, or what a leftover piece measures. */
export interface BoxSize {
  length: number;
  width: number | null;
  height: number | null;
  /** A length unit, or the product's own unit (kg, litre) for an amount. */
  unit: string;
}
export const boxText = (s: BoxSize): string => formatBox([s.length, s.width, s.height], s.unit) ?? '';
/** Two sizes are the same line when this matches. Empty for a line that is not cut. */
export const boxKey = (s?: BoxSize | null): string => (s ? [s.length, s.width ?? '', s.height ?? '', s.unit].join('x') : '');

/** Pieces to be cut from what the line sells: a size, and how many of it. */
export interface Cut {
  size: BoxSize;
  count: number;
}
/** "4 × 2 ft (3 nos), 3 × 2 ft (1 nos)". */
export const cutsText = (cuts: readonly Cut[]): string => cuts.map((c) => `${boxText(c.size)} (${c.count} nos)`).join(', ');
/** Two lines of one product are cut the same way when this matches. Empty for a line that is not cut. */
export const cutsKey = (cuts?: readonly Cut[] | null): string => (cuts ?? []).map((c) => `${boxKey(c.size)}*${c.count}`).join('|');

/** Products counted by length, weight or volume are cut to one number; the rest to two sides. */
const ONE_NUMBER = new Set(['mm', 'cm', 'm', 'in', 'ft', 'rft', 'mtr', 'meter', 'metre', 'g', 'gm', 'kg', 't', 'ml', 'l', 'ltr', 'litre']);
export const oneNumberUnit = (unit?: string | null): boolean => ONE_NUMBER.has((unit ?? '').toLowerCase());

/**
 * The cuts on a saved line. Lines saved before cuts were a list kept one size in feet, with the
 * unit it was typed in, and their quantity counted the pieces.
 */
export const savedCuts = (r: {
  cuts?: readonly Cut[] | null | undefined;
  cutLength?: number | null | undefined;
  cutWidth?: number | null | undefined;
  cutUnit?: 'ft' | 'm' | 'in' | null | undefined;
  quantity?: number | undefined;
}): Cut[] => {
  if (r.cuts?.length) return r.cuts.map(({ size: s, count }) => ({ count, size: { length: s.length, width: s.width ?? null, height: s.height ?? null, unit: s.unit } }));
  if (!r.cutLength) return [];
  const unit = r.cutUnit ?? 'ft';
  const per = { ft: 1, m: 1 / 0.3048, in: 1 / 12 }[unit];
  const places = unit === 'in' ? 10 : 100;
  const back = (feet: number) => (unit === 'ft' ? feet : Math.round((feet / per) * places) / places);
  return [{ count: Math.max(1, Math.round(r.quantity ?? 1)), size: { length: back(r.cutLength), width: r.cutWidth ? back(r.cutWidth) : null, height: null, unit } }];
};

/** "8 ft × 6 ft × 12 mm" from the size fields; null when none is filled in. */
export const formatDims = (length?: number | null, width?: number | null, thickness?: number | null): string | null =>
  [length ? formatFeet(length) : null, width ? formatFeet(width) : null, thickness ? `${thickness} mm` : null].filter(Boolean).join(' × ') || null;

/** What tells one kind of a product from another, in words. Old free-text dimensions show until the size fields are filled. */
export const variantBits = (v: {
  brandName?: string | null | undefined;
  size?: string | null | undefined;
  color?: string | null | undefined;
  dimension?: string | null | undefined;
  length?: number | null | undefined;
  width?: number | null | undefined;
  height?: number | null | undefined;
  sizeUnit?: SizeUnit | null | undefined;
  thickness?: number | null | undefined;
}): string[] => {
  // The register wrote thickness as a size ("6MM"): said once is enough.
  const said = !!v.thickness && v.size?.replace(/\s/g, '').toLowerCase() === `${v.thickness}mm`;
  return [v.brandName, said ? null : v.size, v.color, ([formatBox([v.length, v.width, v.height], v.sizeUnit), v.thickness ? `${v.thickness} mm` : null].filter(Boolean).join(' × ') || v.dimension)].filter((x): x is string => !!x);
};

/** The full size of a sheet as written in a name, such as "8*6" or "8x6" (feet). Thickness is not a size. */
export function sheetSizeFromName(name: string): { length: number; width: number } | null {
  const found = /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*[*x×X]\s*(\d{1,2}(?:\.\d+)?)(?![\d.]|\s*mm)/i.exec(name);
  if (!found) return null;
  const length = Number(found[1]);
  const width = Number(found[2]);
  return length > 0 && width > 0 && length <= 20 && width <= 20 ? { length, width } : null;
}
