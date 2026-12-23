import { Document, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import { createElement as h } from 'react';
import type { PayslipDto } from '@vastu/contracts';

/** The emailed payslip: the same content as the web's printed one (payslip-document.tsx). */

// The built-in PDF fonts have no rupee sign.
const money = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export const payslipMonthName = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

const MUTED = '#6b7280';
const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9, fontFamily: 'Helvetica', color: '#111827' },
  bold: { fontFamily: 'Helvetica-Bold' },
  muted: { color: MUTED },
  head: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 10, borderBottom: '1pt solid #d1d5db' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 8, borderBottom: '1pt solid #d1d5db' },
  fact: { width: '25%', marginBottom: 6 },
  cols: { flexDirection: 'row', gap: 24, marginTop: 10 },
  col: { flex: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  total: { borderTop: '0.5pt solid #9ca3af', marginTop: 3, paddingTop: 3 },
  net: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#f3f4f6', padding: 10, marginTop: 14, fontSize: 13, fontFamily: 'Helvetica-Bold' },
  note: { color: MUTED, fontSize: 8, marginTop: 8 },
});

const row = (label: string, amount: number, key: string, strong = false) =>
  h(View, { key, style: strong ? [s.row, s.total, s.bold] : s.row }, h(Text, null, label), h(Text, null, money(amount)));

export function renderPayslipPdf(p: PayslipDto): Promise<Buffer> {
  const items = (kind: 'EARNING' | 'DEDUCTION') => [
    ...p.lines.filter((l) => l.kind === kind && (kind === 'EARNING' || l.amount > 0)).map((l) => ({ key: l.code, label: l.name, amount: l.amount })),
    ...p.adjustments.filter((a) => a.kind === kind).map((a) => ({ key: a.id, label: a.label, amount: a.amount })),
  ];
  const deductions = items('DEDUCTION');
  const employer = p.lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION' && l.amount > 0);
  const facts: Array<[string, string | null]> = [
    ['Name', p.name],
    ['Employee code', p.employeeCode],
    ['Designation', p.designation],
    ['Type', p.employmentType === 'CONTRACTUAL' ? 'Contractual' : 'Salaried'],
    ['UAN', p.ids.uan],
    ['ESI number', p.ids.esiNumber],
    ['PAN', p.ids.pan],
    ['Bank', p.bank.accountLast4 ? `XXXX${p.bank.accountLast4}${p.bank.ifsc ? ` · ${p.bank.ifsc}` : ''}` : null],
    ['Days in month', num(p.days.days)],
    ['Working days', num(p.days.workingDays)],
    ['Loss of pay days', num(p.days.lopDays)],
    ['Paid days', num(p.days.paidDays)],
  ];
  const doc = h(
    Document,
    null,
    h(
      Page,
      { size: 'A4', style: s.page },
      h(
        View,
        { style: s.head },
        h(View, { style: { maxWidth: 320 } }, h(Text, { style: [s.bold, { fontSize: 14 }] }, p.company?.name || 'Payslip'), h(Text, { style: s.muted }, p.company?.address ?? '')),
        h(View, { style: { alignItems: 'flex-end' } }, h(Text, { style: s.muted }, 'PAYSLIP'), h(Text, { style: [s.bold, { fontSize: 12 }] }, payslipMonthName(p.month))),
      ),
      h(View, { style: s.facts }, ...facts.map(([label, value]) => h(View, { key: label, style: s.fact }, h(Text, { style: s.muted }, label), h(Text, { style: s.bold }, value || '-')))),
      h(
        View,
        { style: s.cols },
        h(View, { style: s.col }, h(Text, { style: [s.bold, s.muted] }, 'EARNINGS'), ...items('EARNING').map((e) => row(e.label, e.amount, e.key)), row('Gross', p.totals.gross, 'gross', true)),
        h(
          View,
          { style: s.col },
          h(Text, { style: [s.bold, s.muted] }, 'DEDUCTIONS'),
          ...(deductions.length ? deductions.map((e) => row(e.label, e.amount, e.key)) : [h(Text, { key: 'none', style: [s.muted, { paddingVertical: 2 }] }, 'None')]),
          row('Total deductions', p.totals.deductions, 'total', true),
        ),
      ),
      h(View, { style: s.net }, h(Text, null, 'Net pay'), h(Text, null, money(p.totals.net))),
      ...(employer.length ? [h(Text, { key: 'employer', style: s.note }, `Paid by the employer on top: ${employer.map((l) => `${l.name} ${money(l.amount)}`).join(' · ')}.`)] : []),
      h(Text, { style: [s.note, { textAlign: 'center', marginTop: 24 }] }, 'This is a computer-generated payslip and needs no signature.'),
    ),
  );
  return renderToBuffer(doc);
}
