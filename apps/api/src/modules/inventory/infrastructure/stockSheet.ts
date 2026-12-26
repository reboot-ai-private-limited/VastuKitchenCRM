import ExcelJS from 'exceljs';
import { MAX_STOCK_IMPORT_ROWS, STOCK_IMPORT_COLUMNS, type StockImportColumn } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { RegisterRow } from '../domain/register.js';
import type { SheetRow } from '../domain/stockImport.js';

const EXAMPLE = 'EXAMPLE';

/** What a cell shows: a formula's saved result, rich text joined. */
function plain(value: ExcelJS.CellValue): string | number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('');
    if ('result' in value) return plain(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text);
  }
  return undefined;
}

/**
 * The rows of the first sheet that has ITEM and CLOSE_STK headings, so the stock register can be
 * uploaded as it is. Other columns are ignored.
 */
export async function readStockSheet(file: Buffer): Promise<SheetRow[]> {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(file as unknown as ArrayBuffer);
  } catch {
    throw AppError.badRequest('That file could not be read. Upload an Excel .xlsx file.');
  }
  for (const sheet of book.worksheets) {
    for (let head = 1; head <= Math.min(10, sheet.rowCount); head++) {
      const at = new Map<string, number>();
      sheet.getRow(head).eachCell((cell, col) => {
        const name = String(plain(cell.value) ?? '').trim().toUpperCase().replace(/\s+/g, '_');
        if (name && !at.has(name)) at.set(name, col);
      });
      if (!at.has('ITEM') || !at.has('CLOSE_STK')) continue;

      const rows: SheetRow[] = [];
      for (let line = head + 1; line <= sheet.rowCount; line++) {
        const row = sheet.getRow(line);
        const read = (name: string) => (at.has(name) ? plain(row.getCell(at.get(name)!).value) : undefined);
        const values: SheetRow['values'] = {};
        for (const column of STOCK_IMPORT_COLUMNS) {
          const v = read(column);
          if (v !== undefined && String(v).trim() !== '') values[column as StockImportColumn] = v;
        }
        // A formula that comes to zero is saved without its result.
        if (values.CLOSE_STK === undefined && at.has('OPEN_STK')) {
          const [open, add, less] = ['OPEN_STK', 'STK_ADD', 'STK_LESS'].map((c) => Number(read(c) ?? 0) || 0);
          values.CLOSE_STK = open! + add! - less!;
        }
        const item = String(values.ITEM ?? '').trim();
        if (item.toUpperCase().startsWith(EXAMPLE)) continue;
        // Spare rows hold nothing but the register's formulas.
        if (!item && Object.keys(values).every((k) => k === 'CLOSE_STK' && !Number(values.CLOSE_STK))) continue;
        rows.push({ line, values });
      }
      if (rows.length === 0) throw AppError.badRequest('The sheet has no items under its headings.');
      if (rows.length > MAX_STOCK_IMPORT_ROWS)
        throw AppError.badRequest(`Upload at most ${MAX_STOCK_IMPORT_ROWS} rows at a time.`);
      return rows;
    }
  }
  throw AppError.badRequest('No sheet has ITEM and CLOSE_STK headings. Start from the template.');
}

const HELP: [string, string][] = [
  ['ITEM', 'Required. Rows with the same name become one product with several sizes or colours.'],
  ['BRAND', 'Optional.'],
  ['ARTICLE_NO', 'Optional. Used as the code; left empty, one is made.'],
  ['COLOUR', 'Optional.'],
  ['SIZE', 'Optional.'],
  ['UNIT', 'PCS, SET, SHEET or BOX. Empty means pieces.'],
  ['LOCATION', 'Rack in the Main Warehouse. Several racks as R1/R2: the stock goes in the first.'],
  ['CLOSE_STK', 'Required column. How many are in stock now.'],
  ['REMARKS', 'Optional. Kept on the opening-stock line.'],
  ['CATEGORY', 'Optional. Empty: worked out from the item name.'],
  ['MIN_LEVEL', 'Optional. Warn when stock reaches this.'],
  ['COST_PRICE', 'Optional, in rupees.'],
  ['SALE_PRICE', 'Optional, in rupees. With PACK_SIZE, prices are per pack.'],
  ['PACK_SIZE', 'Optional. Pieces in one box. With UNIT BOX, CLOSE_STK is boxes and is stored as pieces; otherwise CLOSE_STK is pieces.'],
  ['LENGTH_FT', 'Optional. Full length in feet.'],
  ['WIDTH_FT', 'Optional. Sheet width in feet.'],
  ['THICKNESS_MM', 'Optional.'],
];

export async function stockTemplate(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Stock', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = STOCK_IMPORT_COLUMNS.map((c) => ({ header: c, width: c === 'ITEM' ? 36 : 14 }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRow([`${EXAMPLE} HW_SOFT CLOSE HINGE`, 'Hettich', '12345', 'Steel', '0 crank', 'PCS', 'R1', 40, '', 'Hardware', 10, 90, 120, '', '', '', '']);
  sheet.addRow([`${EXAMPLE} MDF BOARD`, 'Century', '', 'White', '8x4 18mm', 'SHEET', 'R7', 12, '1 damaged', '', '', '', '', '', 8, 4, 18]);
  const help = book.addWorksheet('How to fill');
  help.columns = [{ header: 'Column', width: 14 }, { header: 'What goes in it', width: 90 }];
  help.getRow(1).font = { bold: true };
  help.addRows(HELP);
  help.addRow(['', `Rows whose ITEM starts with "${EXAMPLE}" are ignored.`]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const sum = (days: number[]) => days.reduce((a, b) => a + b, 0);

/** The month's register in the client's layout, with the same formulas, so it can be worked on in Excel. */
export async function registerSheet(rows: RegisterRow[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Register', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const headings = [
    'ITEM', 'BRAND', 'ARTICLE_NO', 'COLOUR', 'SIZE', 'UNIT', 'LOCATION', 'OPEN_STK', 'STK_ADD', 'STK_LESS', 'CLOSE_STK', 'REMARKS',
    ...DAYS.map((d) => `L${d}`), 'TOTAL', ...DAYS.map((d) => `A${d}`), 'TOTAL2',
  ];
  sheet.columns = headings.map((header, i) => ({ header, width: i === 0 ? 40 : i < 12 ? 13 : i === 43 || i === 75 ? 9 : 5 }));
  sheet.getRow(1).font = { bold: true };
  const first = { less: 13, total: 44, add: 45, total2: 76 };
  const letter = (col: number) => sheet.getColumn(col).letter;
  rows.forEach((r, i) => {
    const n = i + 2;
    const less = sum(r.less);
    const add = sum(r.add);
    sheet.addRow([
      r.item, r.brand, r.article, r.color, r.size, r.unit, r.location, r.opening,
      { formula: `${letter(first.total2)}${n}`, result: add },
      { formula: `${letter(first.total)}${n}`, result: less },
      { formula: `(H${n}+I${n})-J${n}`, result: r.opening + add - less },
      '',
      ...r.less.map((q) => q || null),
      { formula: `SUM(${letter(first.less)}${n}:${letter(first.total - 1)}${n})`, result: less },
      ...r.add.map((q) => q || null),
      { formula: `SUM(${letter(first.add)}${n}:${letter(first.total2 - 1)}${n})`, result: add },
    ]);
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}
