/**
 * Sizes of things that are cut. A bar has a length; a sheet has a length and a width. Everything is
 * stored in feet to four decimals (about a thousandth of an inch), so feet and inches come back as typed.
 */
export const CUT_TYPES = ['LENGTH', 'SHEET'] as const;
export type CutType = (typeof CUT_TYPES)[number];
/** How a product is set up: as its unit says (the Unit master), or its own answer. */
export const CUT_RULES = ['UNIT', 'NONE', ...CUT_TYPES] as const;
export type CutRule = (typeof CUT_RULES)[number];
export const CUT_TYPE_LABEL: Record<CutType | 'NONE', string> = { NONE: 'Not cut', LENGTH: 'By length', SHEET: 'Sheet' };

export interface CutSize {
  length: number;
  /** Sheets only. */
  width?: number | null | undefined;
}

export const roundFeet = (n: number) => Math.round(n * 10_000) / 10_000;
/** Forgives rounding: a third of 4 ft typed as 16 in still gives three pieces. In feet, about 0.01 in. */
const SLACK = 0.001;

export const splitFeet = (feet: number): { ft: number; inch: number } => {
  const inches = Math.round(feet * 12 * 100) / 100;
  const ft = Math.floor(inches / 12);
  return { ft, inch: Math.round((inches - ft * 12) * 100) / 100 };
};
export const joinFeet = (ft: number, inch: number) => roundFeet(ft + inch / 12);

/** "8 ft", "4 ft 3 in", "9 in". */
export const formatFeet = (feet: number): string => {
  const { ft, inch } = splitFeet(feet);
  if (!inch) return `${ft} ft`;
  return ft ? `${ft} ft ${inch} in` : `${inch} in`;
};
export const formatSize = (s: CutSize): string =>
  s.width ? `${formatFeet(s.length)} × ${formatFeet(s.width)}` : formatFeet(s.length);

/** The units a product's size can be typed in. */
export const SIZE_UNITS = ['mm', 'cm', 'm', 'in', 'ft'] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];
const FEET_IN: Record<SizeUnit, number> = { mm: 1 / 304.8, cm: 10 / 304.8, m: 1000 / 304.8, in: 1 / 12, ft: 1 };
/** Cut pieces are still kept in feet. A size saved before units existed is in feet. */
export const toFeet = (n: number, unit?: SizeUnit | null): number => roundFeet(n * FEET_IN[unit ?? 'ft']);

/** "8 × 4 ft" or "2400 × 600 × 18 mm", as typed. */
export const formatBox = (values: (number | null | undefined)[], unit?: SizeUnit | null): string | null => {
  const set = values.filter((n): n is number => !!n);
  if (set.length === 0) return null;
  // Feet saved as feet and inches ("4 ft 2 in") read better that way than as 4.1667.
  if ((unit ?? 'ft') === 'ft' && set.some((n) => Math.abs(n * 100 - Math.round(n * 100)) > 1e-6)) return set.map(formatFeet).join(' × ');
  return `${set.join(' × ')} ${unit ?? 'ft'}`;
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

/** Length for a bar, area for a sheet: what leftovers are compared and added up by. */
export const sizeAmount = (s: CutSize): number => s.length * (s.width || 1);

const along = (from: number, piece: number) => Math.floor((from + SLACK) / piece);

/** How a piece lies on the sheet: turned a quarter if that gives more. */
function grid(from: CutSize, cut: CutSize) {
  const fw = from.width ?? 0;
  const cw = cut.width ?? 0;
  const straight = { a: cut.length, b: cw, cols: along(from.length, cut.length), rows: along(fw, cw) };
  const turned = { a: cw, b: cut.length, cols: along(from.length, cw), rows: along(fw, cut.length) };
  return turned.cols * turned.rows > straight.cols * straight.rows ? turned : straight;
}

/** How many pieces of `cut` one bar, sheet or leftover gives. */
export const cutsFrom = (from: CutSize, cut: CutSize): number => {
  if (!cut.width) return along(from.length, cut.length);
  const g = grid(from, cut);
  return g.cols * g.rows;
};

/** Does `piece` fit inside `from` (a sheet piece may be turned)? */
export const fitsIn = (piece: CutSize, from: CutSize): boolean =>
  piece.width ? cutsFrom(from, piece) > 0 : piece.length <= from.length + SLACK;

/** What is left of one bar or sheet after `count` pieces are cut from it. */
export function leftoversOf(from: CutSize, cut: CutSize, count: number): CutSize[] {
  if (count <= 0) return [{ ...from }];
  if (!cut.width) {
    const rest = roundFeet(from.length - count * cut.length);
    return rest > SLACK ? [{ length: rest, width: null }] : [];
  }
  const L = from.length;
  const W = from.width ?? 0;
  const g = grid(from, cut);
  const n = Math.min(count, g.cols * g.rows);
  const cols = Math.min(n, g.cols);
  const rows = Math.ceil(n / g.cols);
  const blockL = cols * g.a;
  const blockW = rows * g.b;
  // The two ways to split the L-shaped rest; the one keeping the biggest piece wins.
  const ways: CutSize[][] = [
    [{ length: L - blockL, width: W }, { length: blockL, width: W - blockW }],
    [{ length: L, width: W - blockW }, { length: L - blockL, width: blockW }],
  ];
  const biggest = (w: CutSize[]) => Math.max(...w.map((s) => (s.length > SLACK && (s.width ?? 0) > SLACK ? sizeAmount(s) : 0)));
  const rest = biggest(ways[0]!) >= biggest(ways[1]!) ? ways[0]! : ways[1]!;
  const gap = rows > 1 ? rows * g.cols - n : 0;
  if (gap > 0) rest.push({ length: gap * g.a, width: g.b });
  return rest
    .filter((s) => s.length > SLACK && (s.width ?? 0) > SLACK)
    .map((s) => ({ length: roundFeet(s.length), width: roundFeet(s.width as number) }));
}

/** The full size of a sheet as written in a name, such as "8*6" or "8x6" (feet). Thickness is not a size. */
export function sheetSizeFromName(name: string): { length: number; width: number } | null {
  const found = /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*[*x×X]\s*(\d{1,2}(?:\.\d+)?)(?![\d.]|\s*mm)/i.exec(name);
  if (!found) return null;
  const length = Number(found[1]);
  const width = Number(found[2]);
  return length > 0 && width > 0 && length <= 20 && width <= 20 ? { length, width } : null;
}
