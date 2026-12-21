'use client';

import type { DeliveryDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { useProjectDeliveries } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';

/** Where a delivery stands, in the words the Dispatch team uses. */
export function deliveryState(d: Pick<DeliveryDto, 'status' | 'availability'>): {
  label: string;
  tone: 'success' | 'warning' | 'secondary';
} {
  if (d.status === 'DONE') return { label: 'Delivered', tone: 'success' };
  if (d.status === 'CANCELLED') return { label: 'Cancelled', tone: 'secondary' };
  if (d.availability === 'READY') return { label: 'Ready to send', tone: 'success' };
  if (d.availability === 'PARTIAL') return { label: 'Part ready', tone: 'warning' };
  return { label: 'Waiting for stock', tone: 'warning' };
}

const VARIANT = { success: 'default', warning: 'outline', secondary: 'secondary' } as const;

/** Inside the Dispatch step: the warehouse deliveries of this project's orders, and their status. */
export function ProjectDeliveriesSection({ projectId }: { projectId: string }) {
  const q = useProjectDeliveries(projectId);
  // No access to deliveries (or an older server): show nothing rather than an error.
  if (q.isError || q.isPending) return null;
  const items = q.data.items;
  return (
    <section aria-label="Deliveries" className="space-y-2 rounded-xl border p-3 text-sm">
      <h3 className="font-semibold">Warehouse deliveries</h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground">No delivery for this project yet.</p>
      ) : (
        <ul className="divide-y">
          {items.map((d) => {
            const state = deliveryState(d);
            const sent = d.lines.reduce((n, l) => n + l.delivered, 0);
            const set = d.lines.reduce((n, l) => n + (d.status === 'DONE' ? l.delivered : l.reserved), 0);
            const all = d.lines.reduce((n, l) => n + l.expected, 0);
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium">{d.number}</span>
                <span className="text-muted-foreground">{d.salesOrderNumber}</span>
                <Badge variant={VARIANT[state.tone]} className="ml-auto">
                  {state.label}
                </Badge>
                <span className="text-muted-foreground w-full text-xs">
                  {d.status === 'DONE'
                    ? `${formatQty(sent)} sent${d.doneBy ? ` by ${d.doneBy.name}` : ''}`
                    : `${formatQty(set)} of ${formatQty(all)} set aside`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
