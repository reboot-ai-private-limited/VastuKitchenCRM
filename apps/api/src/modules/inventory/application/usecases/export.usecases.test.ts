import { describe, expect, it } from 'vitest';
import { renderTablePdf } from '../../infrastructure/tablePdf.js';
import { toCsv, type TableDoc } from './export.usecases.js';

const doc: TableDoc = {
  title: 'Purchase order PO/2026/0001',
  info: ['Vendor: Acme, "Best" Ply'],
  columns: [{ header: 'Product' }, { header: 'Ordered', align: 'right' }, { header: 'Total', align: 'right' }],
  rows: [
    ['Plywood BWP · Century · 12 mm', 25, 89680],
    ['Hinge, soft-close', 120, 1200],
  ],
  totals: [['Total', 90880]],
  filename: 'PO-2026-0001',
};

describe('order and report downloads', () => {
  it('writes a CSV Excel can open: BOM, quoted commas and quotes, rows, totals', () => {
    const csv = toCsv(doc);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Vendor: Acme, ""Best"" Ply"');
    expect(csv).toContain('"Hinge, soft-close",120,1200');
    expect(csv.trimEnd().endsWith('Total,90880')).toBe(true);
  });

  it('renders a real PDF', async () => {
    const pdf = await renderTablePdf(doc);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
