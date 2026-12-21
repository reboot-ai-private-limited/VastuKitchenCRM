import type { GatePassDto } from '@vastu/contracts';
import { renderTablePdf } from '@/shared/pdf/tablePdf.js';

const when = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(iso),
  );

/** The slip the carrier shows at the gate. No prices. */
export const gatePassPdf = (p: GatePassDto, company: string, timeZone: string): Promise<Buffer> =>
  renderTablePdf({
    title: `${company} · Gate pass ${p.number}`,
    info: [
      p.status === 'CANCELLED'
        ? 'CANCELLED - not valid'
        : p.goneOut
          ? `Gone out ${when(p.goneOut.at, timeZone)}`
          : 'Not yet gone out',
      `Issued ${when(p.issuedAt, timeZone)} by ${p.issuedBy.name}`,
      `Project: ${p.projectName}`,
      ...(p.customerName ? [`Customer: ${p.customerName}`] : []),
      ...(p.siteAddress ? [`Site: ${p.siteAddress}`] : []),
      `Taken by: ${p.carrierName}${p.carrierPhone ? `, ${p.carrierPhone}` : ''}`,
      ...(p.vehicleNo ? [`Vehicle: ${p.vehicleNo}`] : []),
      ...(p.note ? [`Note: ${p.note}`] : []),
    ],
    columns: [
      { header: '#', align: 'right' },
      { header: 'Product' },
      { header: 'Unit' },
      { header: 'Quantity', align: 'right' },
    ],
    rows: p.items.map((i, n) => [n + 1, i.label, i.unit ?? '', i.quantity]),
    totals: [['Lines', p.items.length]],
    filename: p.number,
  });
