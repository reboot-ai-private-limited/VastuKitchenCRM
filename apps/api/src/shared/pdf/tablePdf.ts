import { Document, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import { createElement as h } from 'react';

/** A table to put in a file: the same rows make the PDF and the spreadsheet. */
export interface TableDoc {
  title: string;
  /** Lines under the title: who, when. */
  info: string[];
  columns: { header: string; align?: 'right' }[];
  rows: (string | number)[][];
  /** Label and value, shown under the table (totals). */
  totals: [string, string | number][];
  filename: string;
}

const GREEN = '#0f766e';
const MUTED = '#6b7280';

const s = StyleSheet.create({
  page: { padding: 32, fontSize: 8.5, fontFamily: 'Helvetica', color: '#111827' },
  title: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: GREEN, paddingBottom: 6, borderBottom: `1pt solid ${GREEN}` },
  info: { color: MUTED, marginTop: 3 },
  th: { flexDirection: 'row', marginTop: 14, paddingBottom: 4, borderBottom: '0.5pt solid #d1d5db', color: GREEN, fontFamily: 'Helvetica-Bold' },
  tr: { flexDirection: 'row', paddingVertical: 4, borderBottom: '0.5pt solid #f3f4f6' },
  right: { textAlign: 'right' },
  totals: { marginTop: 10, alignSelf: 'flex-end', width: 200 },
  trow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  foot: { position: 'absolute', bottom: 18, left: 32, right: 32, textAlign: 'center', color: MUTED, fontSize: 7 },
});

/** `₹` is not in the built-in PDF fonts: money is written as plain numbers (the column says what it is). */
const fmt = (v: string | number): string => (typeof v === 'number' ? v.toLocaleString('en-IN') : v);

/** The product / text columns get more room than the number columns. */
const weight = (header: string, textual: boolean) => (textual ? (header === 'Product' ? 5 : 2) : 1.2);

export async function renderTablePdf(d: TableDoc): Promise<Buffer> {
  const w = d.columns.map((c, i) => weight(c.header, d.rows.some((r) => typeof r[i] === 'string') && c.align !== 'right'));
  const cellOf = (text: string, i: number, key: number) =>
    h(Text, { key, style: [{ flex: w[i] ?? 1, paddingRight: 4 }, ...(d.columns[i]?.align === 'right' ? [s.right] : [])] }, text);
  const doc = h(
    Document,
    { title: d.title },
    h(
      Page,
      { size: 'A4', orientation: d.columns.length > 7 ? 'landscape' : 'portrait', style: s.page },
      h(Text, { style: s.title }, d.title),
      ...d.info.map((i, k) => h(Text, { key: `i${k}`, style: s.info }, i)),
      h(View, { style: s.th, fixed: true }, ...d.columns.map((c, i) => cellOf(c.header, i, i))),
      ...d.rows.map((r, ri) => h(View, { key: ri, style: s.tr, wrap: false }, ...r.map((v, i) => cellOf(fmt(v), i, i)))),
      h(
        View,
        { style: s.totals, wrap: false },
        ...d.totals.map(([k, v], i) => h(View, { key: i, style: s.trow }, h(Text, null, k), h(Text, { style: { fontFamily: 'Helvetica-Bold' } }, fmt(v)))),
      ),
      h(Text, { style: s.foot, fixed: true, render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `${pageNumber} / ${totalPages}` }),
    ),
  );
  return renderToBuffer(doc);
}
