'use client';

import { Truck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import {type DeliveryDto, type DeliveryStatus, boxText} from '@vastu/contracts';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCanOpen } from '@/lib/api/access';
import { useCancelDelivery, useDeliveries, type StockListFilters } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { useCanEdit } from '@/lib/api/access';
import { useMayChangePieces } from '@/lib/api/cut-pieces';
import { LeftoverDialog } from './cut-piece-dialogs';
import { DeliveryDialog } from './delivery-dialog';
import { ReturnDialog } from './return-dialog';
import { useMayReturn } from '@/lib/api/returns';
import { SentEarly } from './early-delivery';
import { DeliveryStatusBadge } from './po-status-badge';

export const DELIVERY_FILTERS: { value: DeliveryStatus; label: string }[] = [
  { value: 'READY', label: 'Open' },
  { value: 'DONE', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function DeliveriesList({ filters, status }: { filters: StockListFilters; status: DeliveryStatus | null }) {
  const seesOrders = useCanOpen('stocks');
  const [page, setPage] = useState(1);
  const [delivering, setDelivering] = useState<DeliveryDto | null>(null);
  const [returning, setReturning] = useState<string | null>(null);
  const may = useMayReturn();
  const mayPieces = useMayChangePieces();
  const mayDeliver = useCanEdit('deliveries');
  const [leftover, setLeftover] = useState<DeliveryDto | null>(null);
  const list = useDeliveries({ ...filters, page, status });
  const cancel = useCancelDelivery();
  const rows = list.data?.items ?? [];

  return (
    <>
      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Truck} title="Nothing here" description="Deliveries appear when you confirm a sales order." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Delivery</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.number}</TableCell>
                  <TableCell>
                    {seesOrders ? <Link href={`/inventory/sales/${d.salesOrderId}`} className="hover:underline">{d.salesOrderNumber}</Link> : d.salesOrderNumber}
                  </TableCell>
                  <TableCell>{d.customerName ?? '—'}</TableCell>
                  <TableCell className="text-sm">
                    {d.lines.map((l) => (
                      <span key={l.id} className="block">
                        {l.label} · {d.status === 'DONE' ? formatQty(l.delivered) : `${formatQty(l.reserved)} of ${formatQty(l.expected)}`} {l.unit}
                        {l.pieces.map((p) => (
                          <span key={p.code} className="text-muted-foreground block text-xs">Take {p.code} ({boxText(p.size)}, {p.location})</span>
                        ))}
                      </span>
                    ))}
                  </TableCell>
                  <TableCell><div className="flex flex-wrap gap-1"><DeliveryStatusBadge status={d.status} availability={d.availability} /><SentEarly early={d.early} /></div></TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {d.status === 'DONE' && (mayPieces || mayDeliver) && d.lines.some((l) => l.cuts.length === 0 && l.delivered > 0) && (
                      <Button size="sm" variant="ghost" onClick={() => setLeftover(d)}>Save leftover</Button>
                    )}
                    {d.status === 'DONE' && may.CUSTOMER && (
                      <Button size="sm" variant="ghost" onClick={() => setReturning(d.salesOrderId)}>Return</Button>
                    )}
                    {d.status === 'READY' && (
                      <>
                        <Button size="sm" disabled={d.availability === 'WAITING'} onClick={() => setDelivering(d)}>Deliver</Button>{' '}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={cancel.isPending}
                          onClick={() =>
                            cancel.mutate(d.id, {
                              onSuccess: () => toast.success('Delivery cancelled'),
                              onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not cancel.'),
                            })
                          }
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {list.data.page} of {list.data.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {leftover && <LeftoverDialog delivery={leftover} onClose={() => setLeftover(null)} />}
      {delivering && <DeliveryDialog delivery={delivering} onClose={() => setDelivering(null)} />}
      {returning && <ReturnDialog kind="CUSTOMER" orderId={returning} onClose={() => setReturning(null)} />}
    </>
  );
}
