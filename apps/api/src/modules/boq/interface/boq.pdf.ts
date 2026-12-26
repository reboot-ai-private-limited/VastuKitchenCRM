import { BOQ_GROUP_LABEL, type BoqDto, formatSize} from '@vastu/contracts';
import { renderTablePdf } from '@/shared/pdf/tablePdf.js';

const STOCK = { AVAILABLE: 'In stock', PARTIAL: 'Part in stock', NONE: 'Not in stock' } as const;

/**
 * The BOQ as a plain list for Back office: product, quantity, stock and what is still to buy.
 * No prices or discounts: it is not for the customer.
 */
export const boqPdf = (boq: BoqDto, projectName: string, company: string): Promise<Buffer> =>
  renderTablePdf({
    title: `${company} · BOQ`,
    info: [`Project: ${projectName}`, `Products: ${boq.lines.length}`],
    columns: [
      { header: '#', align: 'right' },
      { header: 'Code' },
      { header: 'Product' },
      { header: 'Group' },
      { header: 'Unit' },
      { header: 'Qty', align: 'right' },
      { header: 'Stock' },
      { header: 'To buy', align: 'right' },
    ],
    rows: boq.lines.map((l, n) => [
      n + 1,
      l.code,
      `${l.label}${l.cutLength ? ` · cut ${formatSize({ length: l.cutLength, width: l.cutWidth })}` : ''}${l.note ? ` (${l.note})` : ''}`,
      BOQ_GROUP_LABEL[l.group],
      l.cutLength ? 'pieces' : (l.unit ?? ''),
      l.quantity,
      STOCK[l.status],
      l.shortfall,
    ]),
    totals: [['Lines', boq.lines.length]],
    filename: `BOQ ${projectName}`,
  });
