'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useReceipt } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { ReceiptStatusBadge } from './po-status-badge';
import type { ReceiptStatus } from '@vastu/contracts';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** One receipt on the purchase order page: its number and status; click to see the products in place. */
export function ReceiptDetails({ id, number, status, action }: { id: string; number: string; status: ReceiptStatus; action?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const r = useReceipt(id, open);
  return (
    <li className="bg-card rounded-lg border">
      <div className="flex items-center gap-3 px-3 py-2">
        <button type="button" aria-expanded={open} className="flex items-center gap-1.5 font-medium" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          {number}
        </button>
        <ReceiptStatusBadge status={status} />
        <span className="ml-auto">{action}</span>
      </div>
      {open && (
        <div className="space-y-2 border-t px-3 py-2 text-sm">
          {r.isPending ? (
            <Skeleton className="h-10 w-full" />
          ) : r.isError ? (
            <p className="text-destructive">Could not load this receipt.</p>
          ) : (
            <>
              <p className="text-muted-foreground text-xs">
                {r.data.status === 'DONE'
                  ? `Received ${r.data.doneAt ? when(r.data.doneAt) : ''}${r.data.doneBy ? ` by ${r.data.doneBy.name}` : ''} · ${r.data.location ?? 'location not recorded'}`
                  : r.data.status === 'CANCELLED'
                    ? 'Cancelled: nothing came on this one.'
                    : 'Waiting for the goods.'}
              </p>
              <table className="w-full text-left">
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th className="py-1 font-normal">Product</th>
                    <th className="py-1 text-right font-normal">{r.data.status === 'DONE' ? 'Expected' : 'Due'}</th>
                    {r.data.status === 'DONE' && <th className="py-1 text-right font-normal">Received</th>}
                  </tr>
                </thead>
                <tbody>
                  {r.data.lines.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="max-w-64 truncate py-1.5" title={l.label}>{l.label}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatQty(l.expected)} {l.unit}</td>
                      {r.data.status === 'DONE' && <td className="py-1.5 text-right tabular-nums">{formatQty(l.received)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </li>
  );
}
