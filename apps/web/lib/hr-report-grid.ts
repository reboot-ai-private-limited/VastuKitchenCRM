import { toCsv } from './csv';

export type Cell = string | number | null;
export type Row = Record<string, Cell>;

export interface Column {
  key: string;
  label: string;
  align?: 'left' | 'right';
  /** Add up the visible rows into a totals row. */
  sum?: boolean;
  /** How a value reads on screen (the export keeps the raw value). */
  format?: (v: Cell) => string;
}

export interface Filters {
  search: string;
  /** column key → chosen value; '' = all. */
  equals: Record<string, string>;
}

export const NO_FILTERS: Filters = { search: '', equals: {} };

export const isFiltered = (f: Filters): boolean => f.search.trim() !== '' || Object.values(f.equals).some((v) => v !== '');

/** Rows that match every chosen value and contain the search text in any cell. */
export function applyFilters(rows: Row[], columns: Column[], f: Filters): Row[] {
  const q = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    for (const [k, v] of Object.entries(f.equals)) if (v !== '' && String(r[k] ?? '') !== v) return false;
    if (!q) return true;
    return columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q));
  });
}

/** The totals of the `sum` columns; other cells empty, the first says "Total". */
export function totalsRow(rows: Row[], columns: Column[]): Row | null {
  if (!columns.some((c) => c.sum)) return null;
  const out: Row = {};
  columns.forEach((c, i) => {
    out[c.key] = c.sum ? rows.reduce((n, r) => n + (typeof r[c.key] === 'number' ? (r[c.key] as number) : 0), 0) : i === 0 ? 'Total' : '';
  });
  return out;
}

/** CSV of exactly the rows given (what is on screen after filtering), with a totals row when there is one. */
export function reportCsv(rows: Row[], columns: Column[]): string {
  const total = totalsRow(rows, columns);
  return toCsv([
    columns.map((c) => c.label),
    ...rows.map((r) => columns.map((c) => String(r[c.key] ?? ''))),
    ...(total ? [columns.map((c) => String(total[c.key] ?? ''))] : []),
  ]);
}

/** The distinct non-empty values of a column, sorted, for a dropdown. */
export const optionsOf = (rows: Row[], key: string): string[] =>
  [...new Set(rows.map((r) => r[key]).filter((v): v is string => typeof v === 'string' && v !== ''))].sort();
