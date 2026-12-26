import type { StockImportColumn } from '@vastu/contracts';

/** One row of the uploaded sheet; `line` is its row number there. */
export interface SheetRow {
  line: number;
  values: Partial<Record<StockImportColumn, string | number>>;
}

export interface PlannedVariant {
  brand: string | null;
  article: string | null;
  color: string | null;
  size: string | null;
  length: number | null;
  width: number | null;
  thickness: number | null;
  packSize: number | null;
  costPrice: number | null;
  salePrice: number | null;
  /** Rack name to quantity, with the remarks and extra racks that go on the opening-stock note. */
  stock: Map<string, { quantity: number; notes: Set<string> }>;
}

export interface PlannedProduct {
  name: string;
  category: string;
  unit: string;
  minLevel: number;
  variants: PlannedVariant[];
}

export interface ImportIssue {
  line: number;
  message: string;
}

export const NO_RACK = 'Not assigned';
const UNITS: Record<string, string> = { PCS: 'Pieces', PIECES: 'Pieces', SET: 'Set', SHEET: 'Sheet', BOX: 'Box' };
const MAX_VARIANTS = 60;

export const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const tidy = (v: string | number | undefined) => String(v ?? '').replace(/\s+/g, ' ').trim();

function categoryOf(name: string): string {
  const n = name.toUpperCase();
  if (n.startsWith('HW_')) return 'Hardware';
  if (/BOARD|DOOR/.test(n)) return 'Boards';
  if (n.includes('JOINERY')) return 'Joinery';
  if (n.includes('CUTLERY')) return 'Cutlery';
  return 'Uncategorised';
}

/** Rows into products: one per item name (and unit), one variant per brand, article, colour and size. */
export function planImport(rows: SheetRow[]): { products: PlannedProduct[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const groups = new Map<string, { name: string; units: Map<string, PlannedProduct> }>();
  const seenRows = new Map<string, number>();

  for (const { line, values } of rows) {
    const flag = (message: string) => issues.push({ line, message });
    const cut = (column: StockImportColumn, max: number) => {
      const text = tidy(values[column]);
      if (text.length > max) flag(`${column} is too long and was shortened.`);
      return text.slice(0, max).trim();
    };
    const number = (column: StockImportColumn): number | null => {
      const text = tidy(values[column]).replace(/,/g, '');
      if (!text) return null;
      const n = Number(text);
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        flag(`${column} "${text}" is not a usable number, so it was left out.`);
        return null;
      }
      return n;
    };

    const name = cut('ITEM', 150);
    if (!name) {
      flag('No ITEM name, so the row was skipped.');
      continue;
    }
    const rawUnit = cut('UNIT', 30);
    let unit = rawUnit ? (UNITS[rawUnit.toUpperCase()] ?? rawUnit) : 'Pieces';
    const brand = cut('BRAND', 60) || null;
    if (brand && /^\d+$/.test(brand)) flag(`Brand "${brand}" looks like a code. Check it.`);
    const article = cut('ARTICLE_NO', 60) || null;
    const color = cut('COLOUR', 60) || null;
    const size = cut('SIZE', 60) || null;
    const racks = tidy(values.LOCATION).split('/').map((r) => r.trim().slice(0, 60)).filter(Boolean);
    const rack = racks[0] ?? NO_RACK;
    let quantity = number('CLOSE_STK') ?? 0;
    let packSize = number('PACK_SIZE');
    if (packSize !== null && !(Number.isInteger(packSize) && packSize >= 2 && packSize <= 100_000)) {
      flag(`PACK_SIZE "${packSize}" is not a whole number of 2 or more, so it was left out.`);
      packSize = null;
    }
    // A row counted in boxes of a known size is kept in pieces.
    const boxed = packSize !== null && unit === 'Box';
    if (boxed) {
      unit = 'Pieces';
      quantity *= packSize!;
    }
    const side = (column: 'LENGTH_FT' | 'WIDTH_FT' | 'THICKNESS_MM') => {
      const n = number(column);
      return n !== null && n > 0 && n <= 1000 ? n : null;
    };
    const dims = { length: side('LENGTH_FT'), width: side('WIDTH_FT'), thickness: side('THICKNESS_MM') };
    const remarks = cut('REMARKS', 200);
    const money = (column: 'COST_PRICE' | 'SALE_PRICE') => {
      const n = number(column);
      return n === null ? null : Math.round(n);
    };

    const group = groups.get(fold(name)) ?? { name, units: new Map<string, PlannedProduct>() };
    groups.set(fold(name), group);
    const product = group.units.get(fold(unit)) ?? {
      name: group.name,
      category: cut('CATEGORY', 60) || categoryOf(name),
      unit,
      minLevel: 0,
      variants: [],
    };
    group.units.set(fold(unit), product);
    product.minLevel = Math.max(product.minLevel, (number('MIN_LEVEL') ?? 0) * (boxed ? packSize! : 1));

    const keyOf = (v: { brand: string | null; article: string | null; color: string | null; size: string | null; length: number | null; width: number | null; thickness: number | null }) =>
      [v.brand, v.article, v.color, v.size, v.length, v.width, v.thickness].map((x) => fold(String(x ?? ''))).join('|');
    const key = keyOf({ brand, article, color, size, ...dims });
    let variant = product.variants.find((v) => keyOf(v) === key);
    if (!variant) {
      variant = { brand, article, color, size, ...dims, packSize, costPrice: money('COST_PRICE'), salePrice: money('SALE_PRICE'), stock: new Map() };
      product.variants.push(variant);
    }
    const rowKey = `${fold(name)}|${fold(unit)}|${key}|${fold(rack)}`;
    const first = seenRows.get(rowKey);
    if (first) flag(`Same item and rack as row ${first}: the quantities were added together.`);
    else seenRows.set(rowKey, line);

    const held = variant.stock.get(rack) ?? { quantity: 0, notes: new Set<string>() };
    held.quantity += quantity;
    if (racks.length > 1) held.notes.add(`Also in ${racks.slice(1).join(', ')}`);
    if (remarks) held.notes.add(remarks);
    variant.stock.set(rack, held);
  }

  const products: PlannedProduct[] = [];
  for (const group of groups.values()) {
    // The unit is the product's, so one item kept in two units is two products.
    const several = group.units.size > 1;
    for (const p of group.units.values()) {
      const base = several ? `${p.name} (${p.unit})` : p.name;
      for (let i = 0; i * MAX_VARIANTS < p.variants.length; i++) {
        products.push({ ...p, name: i ? `${base} (${i + 1})` : base, variants: p.variants.slice(i * MAX_VARIANTS, (i + 1) * MAX_VARIANTS) });
      }
    }
  }
  return { products, issues };
}

const slug = (s: string, max: number) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9._/-]+/g, '-')
    .replace(/^[^A-Z0-9]+|-+$/g, '')
    .slice(0, max);

/** A free code: the article number, or one made from the name. `used` collects what is taken. */
export function codeFor(article: string | null, name: string, used: Set<string>): string {
  const base = slug(article ?? '', 36) || slug(name, 30) || 'ITEM';
  let code = base;
  for (let n = 2; used.has(code); n++) code = `${base}-${n}`;
  used.add(code);
  return code;
}
