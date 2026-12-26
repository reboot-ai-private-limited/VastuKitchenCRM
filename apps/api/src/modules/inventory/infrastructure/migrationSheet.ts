import ExcelJS from 'exceljs';
import type { MigrationRow } from '../application/usecases/migrateUnits.usecases.js';

const COLUMNS: [heading: string, key: keyof MigrationRow, width: number][] = [
  ['ITEM', 'item', 44],
  ['CODE', 'code', 22],
  ['UNIT_NOW', 'unitNow', 10],
  ['UNIT', 'unit', 10],
  ['CUTTING', 'cutting', 12],
  ['LENGTH_FT', 'length', 11],
  ['WIDTH_FT', 'width', 11],
  ['THICKNESS_MM', 'thickness', 15],
  ['PACK_UNIT', 'packUnit', 11],
  ['PACK_SIZE', 'packSize', 11],
  ['PRODUCT_ID', 'productId', 26],
  ['VARIANT_ID', 'variantId', 26],
];
const NUMBERS = new Set<keyof MigrationRow>(['length', 'width', 'thickness', 'packSize']);

export async function writeMigrationSheet(rows: MigrationRow[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
  sheet.columns = COLUMNS.map(([header, key, width]) => ({ header, key, width }));
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) sheet.addRow(r);
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function readMigrationSheet(file: Buffer): Promise<MigrationRow[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  if (!sheet) throw new Error('The file has no sheet.');
  const at = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, col) => at.set(String(cell.value).trim().toUpperCase(), col));
  const missing = COLUMNS.filter(([h]) => !at.has(h)).map(([h]) => h);
  if (missing.length > 0) throw new Error(`The file is missing columns: ${missing.join(', ')}. Start from the preview.`);

  const rows: MigrationRow[] = [];
  for (let line = 2; line <= sheet.rowCount; line++) {
    const row = sheet.getRow(line);
    const out: Record<string, string | number | null> = {};
    for (const [heading, key] of COLUMNS) {
      const text = String(row.getCell(at.get(heading)!).value ?? '').trim();
      if (!NUMBERS.has(key)) out[key] = text;
      else if (!text) out[key] = null;
      else {
        const n = Number(text);
        // A slip in the file must not quietly become "leave as it is".
        if (!Number.isFinite(n) || n <= 0) throw new Error(`Row ${line}: ${heading} "${text}" is not a number above 0.`);
        out[key] = n;
      }
    }
    if (out['productId']) rows.push(out as unknown as MigrationRow);
  }
  return rows;
}
