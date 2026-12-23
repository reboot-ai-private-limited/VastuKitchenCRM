import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { Style } from '@react-pdf/types';
import { createElement as h, type ReactElement } from 'react';
import type { DocumentProps } from '@react-pdf/renderer';
import { unitLabel } from '@vastu/contracts';
import type { Proposal } from '../domain/proposal.entity.js';
import type { QuotationPdfPort } from '../domain/quotationPdf.port.js';
import type { CompanyProfile } from '../domain/settings.port.js';
import { CUBICLE_COMPANY } from '@/config/company.js';
import { CUBICLE_FOOTER, CUBICLE_HEADER } from './cubicleLetterhead.js';

const GREEN = '#0f766e';
const MUTED = '#6b7280';

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9, fontFamily: 'Helvetica', color: '#111827' },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottom: `1pt solid ${GREEN}`,
  },
  brand: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: GREEN },
  muted: { color: MUTED, marginTop: 2 },
  right: { textAlign: 'right' },
  title: { fontSize: 14, fontFamily: 'Helvetica-Bold' },
  two: { flexDirection: 'row', marginTop: 14, gap: 24 },
  col: { flex: 1 },
  label: { fontSize: 8, color: GREEN, textTransform: 'uppercase', marginBottom: 2 },
  bold: { fontFamily: 'Helvetica-Bold' },
  th: {
    flexDirection: 'row',
    marginTop: 16,
    paddingBottom: 4,
    borderBottom: '0.5pt solid #d1d5db',
    color: GREEN,
    fontSize: 8,
  },
  tr: { flexDirection: 'row', paddingVertical: 5, borderBottom: '0.5pt solid #f3f4f6' },
  cDesc: { flex: 5 },
  cQty: { flex: 2 },
  cRate: { flex: 2, textAlign: 'right' },
  cAmt: { flex: 2, textAlign: 'right' },
  totals: { marginTop: 10, alignSelf: 'flex-end', width: 200 },
  trow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  grand: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 5,
    borderTop: '0.5pt solid #d1d5db',
    fontSize: 12,
    fontFamily: 'Helvetica-Bold',
    color: GREEN,
  },
  lettered: { paddingTop: 18, paddingBottom: 80 },
  letterTop: { marginBottom: 8 },
  letterBottom: { position: 'absolute', bottom: 14, left: 36, right: 36 },
  swatch: { width: 48, height: 48, marginTop: 4, objectFit: 'cover' },
  terms: { marginTop: 22, paddingTop: 8, borderTop: '0.5pt solid #d1d5db' },
  foot: {
    position: 'absolute',
    bottom: 24,
    left: 36,
    right: 36,
    textAlign: 'center',
    color: MUTED,
    fontSize: 8,
  },
});

/** `₹` is not in the built-in PDF fonts, so the PDF writes "Rs." with Indian digit grouping. */
export const inr = (n: number): string => `Rs. ${n.toLocaleString('en-IN')}`;
const date = (d: Date): string =>
  d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
const t = (style: Style | Style[], text: string): ReactElement => h(Text, { style }, text);

export function buildQuotationDocument(
  p: Proposal,
  profile: CompanyProfile,
  issuedAt: Date,
  /** Colour pictures, already fetched: by public id. */
  swatches: ReadonlyMap<string, Buffer> = new Map(),
): ReactElement<DocumentProps> {
  const cubicle = p.cubicle ?? null;
  const company = cubicle ? CUBICLE_COMPANY : profile;
  // Colours with a picture: shown once each, whichever lines use them.
  const pictured = (cubicle?.colours ?? []).flatMap((c) => {
    const picture = c.publicId ? swatches.get(c.publicId) : undefined;
    return picture ? [{ ...c, picture }] : [];
  });
  const rows = p.items.map((i, idx) =>
    h(
      View,
      { style: s.tr, key: idx, wrap: false },
      h(
        View,
        { style: s.cDesc },
        t(s.bold, i.title),
        ...(i.description ? [t(s.muted, i.description)] : []),
      ),
      t(s.cQty, `${i.quantity} ${unitLabel(i.unit)}`),
      t(s.cRate, inr(i.unitPrice)),
      t(s.cAmt, inr(i.lineTotal)),
    ),
  );
  const row = (label: string, value: string) =>
    h(View, { style: s.trow }, t({}, label), t({}, value));

  return h(
    Document,
    { title: `Quotation ${p.number}`, author: company.name },
    h(
      Page,
      { size: 'A4', style: cubicle ? [s.page, s.lettered] : s.page },
      ...(cubicle ? [h(Image, { style: s.letterTop, src: CUBICLE_HEADER, fixed: true })] : []),
      h(
        View,
        { style: s.head },
        h(
          View,
          {},
          ...(cubicle ? [] : [t(s.brand, company.name), t(s.muted, company.tagline)]),
          t(s.muted, company.address),
        ),
        h(
          View,
          { style: s.right },
          t(s.title, cubicle ? 'ESTIMATE: TOILET CUBICLES' : 'QUOTATION'),
          t(s.muted, p.number),
          t(s.muted, date(issuedAt)),
        ),
      ),
      h(
        View,
        { style: s.two },
        h(
          View,
          { style: s.col },
          t(s.label, 'Prepared for'),
          t(s.bold, p.customer.name),
          ...(p.customer.siteAddress || p.customer.city
            ? [t(s.muted, [p.customer.siteAddress, p.customer.city].filter(Boolean).join(', '))]
            : []),
        ),
        h(
          View,
          { style: s.col },
          t(s.label, 'Project'),
          t(s.bold, p.title),
          ...(p.validUntil ? [t(s.muted, `Valid until ${date(p.validUntil)}`)] : []),
        ),
      ),
      h(
        View,
        { style: s.th },
        t(s.cDesc, 'Description'),
        t(s.cQty, 'Qty'),
        t(s.cRate, 'Rate'),
        t(s.cAmt, 'Amount'),
      ),
      ...rows,
      h(
        View,
        { style: s.totals, wrap: false },
        row('Subtotal', inr(p.subtotal)),
        ...(p.discount > 0 ? [row('Discount', `- ${inr(p.discount)}`)] : []),
        ...(p.gstPercent > 0 ? [row(`GST (${p.gstPercent}%)`, inr(p.taxAmount))] : []),
        h(View, { style: s.grand }, t({}, 'Total'), t({}, inr(p.total))),
      ),
      ...(pictured.length > 0
        ? [
            h(
              View,
              { style: s.two, wrap: false },
              ...pictured.map((c) =>
                h(
                  View,
                  { key: `${c.part}-${c.code}` },
                  t(s.label, c.part === 'BOARD' ? 'Board' : 'Hardware'),
                  t(s.bold, [c.code, c.name].filter(Boolean).join(' · ')),
                  h(Image, { style: s.swatch, src: c.picture }),
                ),
              ),
            ),
          ]
        : []),
      ...(p.terms.trim()
        ? [
            h(
              View,
              { style: s.terms, wrap: false },
              t(s.bold, 'Terms & conditions'),
              t({ marginTop: 3 }, p.terms),
            ),
          ]
        : []),
      ...(p.notes ? [h(View, { style: { marginTop: 10 } }, t(s.muted, p.notes))] : []),
      cubicle
        ? h(Image, { style: s.letterBottom, src: CUBICLE_FOOTER, fixed: true })
        : t(
            s.foot,
            `Thank you for choosing ${company.name}.${company.phone ? ` ${company.phone}` : ''}`,
          ),
    ),
  );
}

/** A colour picture the PDF can draw (JPEG or PNG), or nothing: a missing one never stops the PDF. */
async function fetchPicture(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = Buffer.from(await res.arrayBuffer());
    const jpeg = data[0] === 0xff && data[1] === 0xd8;
    const png = data.subarray(1, 4).toString('ascii') === 'PNG';
    return jpeg || png ? data : null;
  } catch {
    return null;
  }
}

export class ReactPdfQuotation implements QuotationPdfPort {
  constructor(private readonly pictureUrl: (publicId: string) => string | null = () => null) {}

  async render(input: {
    proposal: Proposal;
    company: CompanyProfile;
    issuedAt: Date;
  }): Promise<Buffer> {
    const swatches = new Map<string, Buffer>();
    const chosen = input.proposal.cubicle;
    for (const colour of chosen?.colours ?? []) {
      const url = colour.publicId ? this.pictureUrl(colour.publicId) : null;
      const picture = url ? await fetchPicture(url) : null;
      if (colour.publicId && picture) swatches.set(colour.publicId, picture);
    }
    return renderToBuffer(
      buildQuotationDocument(input.proposal, input.company, input.issuedAt, swatches),
    );
  }
}
