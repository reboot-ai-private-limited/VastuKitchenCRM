import { MAX_BULK_HOLIDAYS, toStateCode, type SaveHolidayBodyDto } from '@vastu/contracts';
import { toCsv } from './csv';

/** Reading holidays from a CSV or Excel sheet: header spellings, dates, states, and what is wrong with a row. */

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 2000;
/** Rows sent per request; the API takes up to this many. */
export const IMPORT_BATCH = MAX_BULK_HOLIDAYS;

/** One cell as a spreadsheet reader hands it over. */
export type Cell = string | number | boolean | Date | null | undefined;

type Field = 'date' | 'name' | 'states';
const ALIASES: Record<Field, string[]> = {
  date: ['date', 'holidaydate', 'day', 'on'],
  name: ['name', 'holiday', 'holidayname', 'occasion', 'description', 'title'],
  states: ['states', 'state', 'statecode', 'statecodes', 'appliesto', 'applicablestates', 'onlyforstates'],
};
const norm = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const pad = (n: number) => String(n).padStart(2, '0');
const isRealDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const ymd = (y: number, m: number, d: number) => (isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);

/**
 * A date cell as YYYY-MM-DD, or null when it is not a real date. Accepts YYYY-MM-DD, DD/MM/YYYY
 * (also with - or .), a real Date (an Excel date cell) and an Excel serial number. A date typed with
 * a slash is day first, as in India: 03/04/2027 is 3 April.
 */
export function parseHolidayDate(value: Cell): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Spreadsheet readers give an Excel date as midnight UTC of that day.
    return ymd(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === 'number') {
    // An Excel serial (days since 1899-12-30) that reached us as a plain number.
    if (!Number.isFinite(value) || value < 20000 || value > 80000) return null;
    return parseHolidayDate(new Date(Math.round((value - 25569) * 86400000)));
  }
  if (typeof value !== 'string') return null;
  const t = value.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(t);
  if (m) return ymd(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) return ymd(+m[3]!, +m[2]!, +m[1]!);
  return null;
}

/** "WB, BR" or "West Bengal; Bihar" into codes; `unknown` are the pieces that are no state. */
export function parseStates(value: Cell): { codes: string[]; unknown: string[] } {
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const piece of String(value ?? '').split(/[,;|/\n]+/)) {
    const t = piece.trim();
    if (!t || /^(all|everyone|all states)$/i.test(t)) continue;
    const code = toStateCode(t);
    if (!code) unknown.push(t);
    else if (!codes.includes(code)) codes.push(code);
  }
  return { codes, unknown };
}

export interface HolidayImportRow {
  /** Line in the file (the header is line 1). */
  line: number;
  date: string | null;
  name: string;
  states: string[];
  /** What is wrong with the row, in words; empty when it can be imported. */
  problems: string[];
}

export interface HolidayImportTable {
  rows: HolidayImportRow[];
  /** Required columns the file does not have. */
  missing: Array<'date' | 'name'>;
  /** Columns that feed nothing. */
  ignored: string[];
}

/** A header line and rows of cells (from `parseCsv` or an Excel sheet) into holiday rows. */
export function mapHolidayTable(table: Cell[][], existing: Array<{ date: string; name: string }> = []): HolidayImportTable {
  const header = (table[0] ?? []).map((h) => String(h ?? '').trim());
  const index = new Map<Field, number>();
  const used = new Set<number>();
  (Object.keys(ALIASES) as Field[]).forEach((field) => {
    const i = header.findIndex((h, n) => !used.has(n) && ALIASES[field].includes(norm(h)));
    if (i >= 0) {
      index.set(field, i);
      used.add(i);
    }
  });
  const missing = (['date', 'name'] as const).filter((f) => !index.has(f));
  const seen = new Set(existing.map((h) => `${h.date}|${h.name.trim().toLowerCase()}`));
  const rows: HolidayImportRow[] = [];
  table.slice(1).forEach((cells, n) => {
    if (cells.every((c) => String(c ?? '').trim() === '')) return;
    const at = (f: Field): Cell => (index.has(f) ? cells[index.get(f)!] : undefined);
    const problems: string[] = [];
    const rawDate = at('date');
    const date = parseHolidayDate(rawDate);
    if (!date) problems.push(rawDate === undefined || rawDate === null || rawDate === '' ? 'Date is missing' : `"${String(rawDate)}" is not a date (use YYYY-MM-DD or DD/MM/YYYY)`);
    const name = String(at('name') ?? '').trim();
    if (!name) problems.push('Name is missing');
    else if (name.length > 80) problems.push('Name is over 80 characters');
    const { codes, unknown } = parseStates(at('states'));
    if (unknown.length) problems.push(`Unknown state: ${unknown.join(', ')}`);
    if (date && name) {
      const key = `${date}|${name.toLowerCase()}`;
      if (seen.has(key)) problems.push('Already in the list for that day');
      seen.add(key);
    }
    rows.push({ line: n + 2, date, name, states: codes, problems });
  });
  return {
    rows,
    missing,
    ignored: header.filter((h, i) => h !== '' && !used.has(i)),
  };
}

/** The rows that can be sent, in the API's shape. */
export const importableRows = (rows: HolidayImportRow[]): Array<HolidayImportRow & { date: string }> =>
  rows.filter((r): r is HolidayImportRow & { date: string } => r.problems.length === 0 && r.date !== null);
export const toBody = (r: { date: string; name: string; states: string[] }): SaveHolidayBodyDto => ({
  date: r.date,
  name: r.name,
  states: r.states,
});

// ---- the template ----

export const TEMPLATE_HEADER = ['date', 'name', 'states'];
export const TEMPLATE_ROWS: string[][] = [
  ['2027-01-26', 'Republic Day', ''],
  ['2027-10-08', 'Durga Puja (Maha Nabami)', 'WB'],
  ['2027-12-24', 'Christmas Eve', 'WB; KA'],
];
export const HOLIDAY_TEMPLATE_CSV = toCsv([TEMPLATE_HEADER, ...TEMPLATE_ROWS]);

// ---- reading a file ----

/** Reads the first sheet of an .xlsx in the browser. Dates come back as Date objects. */
export async function readXlsxTable(file: Blob): Promise<Cell[][]> {
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)) as Cell[][];
}

/** The .xlsx template, built in the browser (dates are written as text so Excel leaves them alone). */
export async function buildHolidayTemplateXlsx(): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const text = (value: string) => ({ value, format: '@' });
  const head = TEMPLATE_HEADER.map((value) => ({ value, fontWeight: 'bold' as const }));
  const data = [head, ...TEMPLATE_ROWS.map((r) => r.map(text))];
  return (await writeXlsxFile(data, { columns: [{ width: 14 }, { width: 34 }, { width: 14 }, { width: 10 }] }).toBlob()) as Blob;
}
