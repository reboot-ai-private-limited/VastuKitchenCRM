import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { readStockSheet, stockTemplate, registerSheet } from './stockSheet.js';

describe('the Excel file', () => {
  it('ignores the template’s examples', async () => {
    await expect(readStockSheet(await stockTemplate())).rejects.toMatchObject({ statusCode: 400 });
  });

  it('reads a register with formulas and spare rows', async () => {
    const book = new ExcelJS.Workbook();
    const s = book.addWorksheet('HW_REGISTER');
    s.addRow(['ITEM', 'OPEN_STK', 'STK_ADD', 'STK_LESS', 'CLOSE_STK']);
    s.addRow(['Hinge', 5, 2, 1, { formula: 'B2+C2-D2', result: 6 }]);
    s.addRow(['Spare', 1, 0, 1, { formula: 'B3+C3-D3' }]);
    s.addRow([null, null, null, null, { formula: 'B4+C4-D4' }]);
    const read = await readStockSheet(Buffer.from(await book.xlsx.writeBuffer()));
    expect(read.map((r) => [r.values.ITEM, r.values.CLOSE_STK])).toEqual([['Hinge', 6], ['Spare', 0]]);
  });

  it('refuses something that is not a spreadsheet', async () => {
    await expect(readStockSheet(Buffer.from('nope'))).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('monthly register sheet', () => {
  it('writes the client layout and can be read back', async () => {
    const less = Array<number>(31).fill(0);
    const add = Array<number>(31).fill(0);
    less[0] = 4;
    add[30] = 10;
    const file = await registerSheet([{ item: 'Hinge', brand: '', article: 'H-1', color: '', size: '', unit: 'pcs', location: 'R1', opening: 20, less, add }]);
    const [row] = await readStockSheet(file);
    expect(row!.values).toMatchObject({ ITEM: 'Hinge', ARTICLE_NO: 'H-1', CLOSE_STK: 26 });
  });
});
