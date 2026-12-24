'use client';

import type { StockReportRowDto } from '@vastu/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatQty } from '@/lib/stocks';

const n = 'text-right tabular-nums';

/** On hand, free to use, incoming, outgoing and the forecast, one row per variant. */
/** "3 damaged · 1 cut piece damaged" */
const damagedText = (r: StockReportRowDto) =>
  [r.damaged > 0 ? `${formatQty(r.damaged)} damaged` : '', r.damagedPieces > 0 ? `${r.damagedPieces} cut ${r.damagedPieces === 1 ? 'piece' : 'pieces'} damaged` : ''].filter(Boolean).join(' · ');

export function ForecastTable({
  rows,
  label,
  damagedHref,
  showPeriod,
  renderAction,
  hrefOf,
}: {
  rows: StockReportRowDto[];
  /** The period shown in the "During …" columns. */
  label: string;
  damagedHref?: ((r: StockReportRowDto) => string) | undefined;
  showPeriod: boolean;
  renderAction?: (r: StockReportRowDto) => React.ReactNode;
  /** Where a row opens. Left out: rows do not open. */
  hrefOf?: ((r: StockReportRowDto) => string) | undefined;
}) {
  const router = useRouter();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-56">Product</TableHead>
          {showPeriod && (
            <>
              <TableHead className={n} title={`At the start of ${label}`}>Opening</TableHead>
              <TableHead className={n}>In</TableHead>
              <TableHead className={n}>Out</TableHead>
              <TableHead className={n} title={`At the end of ${label}`}>Closing</TableHead>
            </>
          )}
          <TableHead className={n}>On hand</TableHead>
          <TableHead className={n}>Free to use</TableHead>
          <TableHead className={n}>Incoming</TableHead>
          <TableHead className={n}>Outgoing</TableHead>
          <TableHead className={n}>Forecast</TableHead>
          {renderAction && <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.variantId} className={hrefOf ? 'cursor-pointer' : undefined} onClick={hrefOf ? () => router.push(hrefOf(r)) : undefined}>
            <TableCell>
              {hrefOf ? (
                <Link href={hrefOf(r)} className="block font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.label}</Link>
              ) : (
                <span className="block font-medium">{r.label}</span>
              )}
              <span className="text-muted-foreground text-xs">{r.code}</span>
                {(r.damaged > 0 || r.damagedPieces > 0) &&
                  (damagedHref ? (
                    <Link href={damagedHref(r)} className="text-destructive block text-xs font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{damagedText(r)}</Link>
                  ) : (
                    <span className="text-destructive block text-xs font-medium">{damagedText(r)}</span>
                  ))}
            </TableCell>
            {showPeriod && (
              <>
                <TableCell className={n}>{formatQty(r.opening)}</TableCell>
                <TableCell className={n}>{r.in ? `+${formatQty(r.in)}` : '—'}</TableCell>
                <TableCell className={n}>{r.out ? `−${formatQty(r.out)}` : '—'}</TableCell>
                <TableCell className={n}>{formatQty(r.closing)}</TableCell>
              </>
            )}
            <TableCell className={n}>{formatQty(r.onHand)} {r.unit}</TableCell>
            <TableCell className={n}>{formatQty(r.free)}</TableCell>
            <TableCell className={n}>{r.incoming ? formatQty(r.incoming) : '—'}</TableCell>
            <TableCell className={n}>{r.outgoing ? formatQty(r.outgoing) : '—'}</TableCell>
            <TableCell className={cn(n, 'font-medium', r.forecast < 0 && 'text-destructive')}>{formatQty(r.forecast)}</TableCell>
            {renderAction && <TableCell className="text-right">{renderAction(r)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
