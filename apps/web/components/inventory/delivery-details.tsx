'use client';

import {type DeliveryAvailability, type DeliveryStatus, boxText} from '@vastu/contracts';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useDelivery } from '@/lib/api/inventory';
import { useMayChangePieces } from '@/lib/api/cut-pieces';
import { Button } from '@/components/ui/button';
import { LeftoverDialog } from './cut-piece-dialogs';
import { formatQty } from '@/lib/stocks';
import { DeliveryStatusBadge } from './po-status-badge';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** One delivery on the sales order page: its number and status; click to see the products in place. */
export function DeliveryDetails({ id, number, status, availability, action }: { id: string; number: string; status: DeliveryStatus; availability: DeliveryAvailability; action?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const d = useDelivery(id, open);
  const may = useMayChangePieces();
  const [saving, setSaving] = useState(false);
  return (
    <li className="bg-card rounded-lg border">
      <div className="flex items-center gap-3 px-3 py-2">
        <button type="button" aria-expanded={open} className="flex items-center gap-1.5 font-medium" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          {number}
        </button>
        <DeliveryStatusBadge status={status} availability={availability} />
        <span className="ml-auto">{action}</span>
      </div>
      {open && (
        <div className="space-y-2 border-t px-3 py-2 text-sm">
          {d.isPending ? (
            <Skeleton className="h-10 w-full" />
          ) : d.isError ? (
            <p className="text-destructive">Could not load this delivery.</p>
          ) : (
            <>
              <p className="text-muted-foreground text-xs">
                {d.data.status === 'DONE'
                  ? `Delivered ${d.data.doneAt ? when(d.data.doneAt) : ''}${d.data.doneBy ? ` by ${d.data.doneBy.name}` : ''}`
                  : d.data.status === 'CANCELLED'
                    ? 'Cancelled: nothing went out on this one.'
                    : 'Waiting to go out.'}
              </p>
              <table className="w-full text-left">
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th className="py-1 font-normal">Product</th>
                    <th className="py-1 text-right font-normal">Due</th>
                    <th className="py-1 text-right font-normal">{d.data.status === 'DONE' ? 'Delivered' : 'Set aside'}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.lines.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="max-w-64 truncate py-1.5" title={l.label}>
                        {l.label}
                        {l.pieces.map((p) => (
                          <span key={p.code} className="text-muted-foreground block text-xs">Take {p.code} ({boxText(p.size)}, {p.location})</span>
                        ))}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{formatQty(l.expected)} {l.unit}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatQty(d.data.status === 'DONE' ? l.delivered : l.reserved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {may && d.data.status === 'DONE' && d.data.lines.some((l) => l.cuts.length === 0 && l.delivered > 0) && (
                <Button size="sm" variant="outline" onClick={() => setSaving(true)}>Save leftover</Button>
              )}
              {saving && <LeftoverDialog delivery={d.data} onClose={() => setSaving(false)} />}
            </>
          )}
        </div>
      )}
    </li>
  );
}
