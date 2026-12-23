'use client';

/** On Production and Dispatch to-dos: what the project ordered and how much has been delivered. */
import { SO_STATUS_LABEL } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { useProjectOrderStatus } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';

export function OrderStatusSection({ projectId }: { projectId: string }) {
  const q = useProjectOrderStatus(projectId);
  // No access (or an older server): show nothing rather than an error.
  if (q.isError || q.isPending) return null;
  const { orders, outstanding } = q.data;
  return (
    <section aria-label="Order delivery status" className="space-y-3 rounded-xl border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Sales order delivery</h3>
        {orders.some((o) => o.status !== 'QUOTATION') && (
          <Badge variant={outstanding ? 'outline' : 'default'} className="ml-auto">
            {outstanding ? 'Not fully delivered' : 'Fully delivered'}
          </Badge>
        )}
      </div>
      {orders.length === 0 && <p className="text-muted-foreground">No sales order for this project yet.</p>}
      {orders.map((order) => (
        <div key={order.id} className="space-y-1">
          <p className="font-medium">
            {order.number}
            <span className="text-muted-foreground font-normal">
              {' '}
              · {SO_STATUS_LABEL[order.status]} ·{' '}
              {order.lines.filter((l) => l.delivered >= l.ordered).length} of {order.lines.length} products delivered
            </span>
          </p>
          <ul className="divide-y">
            {order.lines.map((l, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3 py-1">
                <span>{l.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatQty(l.delivered)} of {formatQty(l.ordered)} {l.unit}
                  {l.delivered >= l.ordered ? ' · done' : l.ready > 0 ? ` · ${formatQty(l.ready)} ready` : ' · waiting'}
                </span>
              </li>
            ))}
          </ul>
          {order.early.map((e) => (
            <p key={e.deliveryNumber} className="text-destructive text-xs">
              Sent early: {e.deliveryNumber} by {e.by}. {e.reason}
            </p>
          ))}
        </div>
      ))}
    </section>
  );
}
