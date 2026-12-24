import type { TableDoc } from '@/shared/pdf/tablePdf.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { PurchaseService } from './purchase.usecases.js';
import type { StockReportMovement, StockReportSort } from '@vastu/contracts';
import type { ReportService } from './report.usecases.js';
import type { SalesService } from './sales.usecases.js';

export type { TableDoc };

export type ExportFormat = 'pdf' | 'csv';
export interface ExportFile {
  filename: string;
  contentType: string;
  body: Buffer | string;
}

export interface ExportDeps {
  purchase: PurchaseService;
  sales: SalesService;
  report: ReportService;
  renderPdf: (doc: TableDoc) => Promise<Buffer>;
}

const cell = (v: string | number): string => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const day = (iso: string) => iso.slice(0, 10);
const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A spreadsheet-ready CSV: the BOM makes Excel read ₹, ×, and Hindi names correctly. */
export const toCsv = (d: TableDoc): string =>
  '\uFEFF' +
  [
    [d.title],
    ...d.info.map((i) => [i]),
    [],
    d.columns.map((c) => c.header),
    ...d.rows,
    [],
    ...d.totals.map(([k, v]) => [k, v]),
  ]
    .map((r) => r.map(cell).join(','))
    .join('\r\n') + '\r\n';

export class ExportService {
  constructor(private readonly d: ExportDeps) {}

  private async file(doc: TableDoc, format: ExportFormat): Promise<ExportFile> {
    return format === 'pdf'
      ? { filename: `${doc.filename}.pdf`, contentType: 'application/pdf', body: await this.d.renderPdf(doc) }
      : { filename: `${doc.filename}.csv`, contentType: 'text/csv; charset=utf-8', body: toCsv(doc) };
  }

  async purchaseOrder(id: string, format: ExportFormat): Promise<ExportFile> {
    const o = await this.d.purchase.get(id);
    return this.file(
      {
        title: `${o.status === 'QUOTATION' ? 'Request for quotation' : 'Purchase order'} ${o.number}`,
        info: [
          `Vendor: ${o.vendor.name}${o.vendor.gstin ? ` (GSTIN ${o.vendor.gstin})` : ''}`,
          ...(o.vendor.address ? [`Address: ${o.vendor.address}`] : []),
          `Date: ${day(o.createdAt)}${o.expectedDate ? ` · Expected: ${o.expectedDate}` : ''}`,
          ...(o.note ? [`Note: ${o.note}`] : []),
        ],
        columns: [
          { header: 'Code' },
          { header: 'Product' },
          { header: 'Ordered', align: 'right' },
          { header: 'Received', align: 'right' },
          { header: 'Remaining', align: 'right' },
          { header: 'Price', align: 'right' },
          { header: 'GST %', align: 'right' },
          { header: 'Total', align: 'right' },
        ],
        rows: o.lines.map((l) => [l.code, l.label, l.quantity, l.receivedQuantity, Math.max(0, l.quantity - l.receivedQuantity), l.unitPrice, l.gstPercent, l.total]),
        totals: [['Subtotal', o.subtotal], ...o.charges.map((c): [string, number] => [c.label, c.amount]), ['GST', o.taxAmount], ['Total ordered', o.total], ...(o.status === 'CLOSED_SHORT' ? ([['Total received', o.receivedTotal]] as [string, number][]) : [])],
        filename: slug(o.number),
      },
      format,
    );
  }

  async salesOrder(id: string, format: ExportFormat): Promise<ExportFile> {
    const o = await this.d.sales.get(id);
    return this.file(
      {
        title: `${o.status === 'QUOTATION' ? 'Quotation' : 'Sales order'} ${o.number}`,
        info: [
          `Customer: ${o.customer.name}${o.customer.phone ? ` · ${o.customer.phone}` : ''}`,
          ...(o.customer.address ? [`Address: ${o.customer.address}`] : []),
          `Date: ${day(o.createdAt)}${o.deliveryDate ? ` · Deliver by: ${o.deliveryDate}` : ''}`,
          ...(o.note ? [`Note: ${o.note}`] : []),
        ],
        columns: [
          { header: 'Code' },
          { header: 'Product' },
          { header: 'Ordered', align: 'right' },
          { header: 'Delivered', align: 'right' },
          { header: 'Price', align: 'right' },
          { header: 'Disc. %', align: 'right' },
          { header: 'GST %', align: 'right' },
          { header: 'Total', align: 'right' },
        ],
        rows: o.lines.map((l) => [l.code, l.label, l.quantity, l.deliveredQuantity, l.unitPrice, l.discountPercent, l.gstPercent, l.total]),
        totals: [['Subtotal', o.subtotal], ...(o.discountAmount > 0 ? ([['Discount', -o.discountAmount]] as [string, number][]) : []), ...o.charges.map((c): [string, number] => [c.label, c.amount]), ['GST', o.taxAmount], ['Total ordered', o.total], ...(o.status === 'CLOSED_SHORT' ? ([['Total delivered', o.deliveredTotal]] as [string, number][]) : [])],
        filename: slug(o.number),
      },
      format,
    );
  }

  async stockReport(q: { from?: string | undefined; to?: string | undefined; search?: string | undefined; categoryId?: string | undefined; includeDrafts: boolean; sort?: StockReportSort | undefined; movement?: StockReportMovement | undefined }, format: ExportFormat): Promise<ExportFile> {
    // Every page, not just the one on screen.
    const first = await this.d.report.run({ ...q, page: 1, pageSize: 100 });
    const items = [...first.items];
    for (let page = 2; page <= first.totalPages; page++) {
      items.push(...(await this.d.report.run({ ...q, page, pageSize: 100 })).items);
    }
    return this.file(
      {
        title: 'Stock report',
        info: [`Period: ${first.range.label}`, ...(q.search ? [`Search: ${q.search}`] : []), ...(q.movement === 'onlyIn' ? ['Only in'] : q.movement === 'onlyOut' ? ['Only out'] : q.movement === 'damaged' ? ['Damaged only'] : []), ...(q.sort === 'mostOut' ? ['Sorted by most out'] : q.sort === 'mostIn' ? ['Sorted by most in'] : []), ...(q.includeDrafts ? ['Draft quotations counted in incoming and outgoing'] : [])],
        columns: [
          { header: 'Code' },
          { header: 'Product' },
          { header: 'Unit' },
          { header: 'Opening', align: 'right' },
          { header: 'In', align: 'right' },
          { header: 'Out', align: 'right' },
          { header: 'Closing', align: 'right' },
          { header: 'Free now', align: 'right' },
          { header: 'Incoming', align: 'right' },
          { header: 'Outgoing', align: 'right' },
          { header: 'Forecast', align: 'right' },
        ],
        rows: items.map((r) => [r.code, r.label, r.unit ?? '', r.opening, r.in, r.out, r.closing, r.free, r.incoming, r.outgoing, r.forecast]),
        totals: [['Products', items.length]],
        filename: `stock-report-${slug(first.range.label)}`,
      },
      format,
    );
  }

  async vendorStatement(vendorId: string, vendorName: string, format: ExportFormat): Promise<ExportFile> {
    const o = await this.d.purchase.vendorOverview(vendorId);
    if (!vendorName) throw AppError.notFound('Vendor not found.');
    return this.file(
      {
        title: `Vendor statement: ${vendorName}`,
        info: [`Orders: ${o.orders} · Still open: ${o.openOrders}`, `Still to receive: ${o.toReceive}`],
        columns: [
          { header: 'Product' },
          { header: 'Last price', align: 'right' },
          { header: 'Lowest', align: 'right' },
          { header: 'Highest', align: 'right' },
          { header: 'Bought', align: 'right' },
          { header: 'Last bought' },
        ],
        rows: o.prices.map((p) => [p.label, p.lastPrice, p.minPrice, p.maxPrice, p.totalQuantity, day(p.lastAt)]),
        totals: [['Bought so far', o.valueBought]],
        filename: `vendor-${slug(vendorName)}`,
      },
      format,
    );
  }
}
