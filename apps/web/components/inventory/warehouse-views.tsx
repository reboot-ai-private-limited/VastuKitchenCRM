'use client';

import { PackageCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ReceiptDto, ReceiptStatus } from '@vastu/contracts';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCanOpen } from '@/lib/api/access';
import { useCancelReceipt, useReceipts } from '@/lib/api/inventory';
import { RECEIPT_LABEL } from '@/lib/inventory-status';
import { formatQty } from '@/lib/stocks';
import { StatusFilter } from './status-filter';
import { ReceiptStatusBadge } from './po-status-badge';
import { DeliveriesList } from './deliveries-list';
import { MovesList } from './moves-list';
import { TransferDialog } from './transfer-dialog';
import { ReceiptDialog } from './receipt-dialog';

const FILTERS: ReceiptStatus[] = ['READY', 'DONE', 'CANCELLED'];

/** Goods coming in from vendors. */
function ReceiptsList() {
  const seesOrders = useCanOpen('stocks');
  const [status, setStatus] = useState<ReceiptStatus | null>(null);
  const [page, setPage] = useState(1);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const list = useReceipts({ page, status });
  const cancel = useCancelReceipt();
  const rows = list.data?.items ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusFilter value={status} options={FILTERS.map((v) => ({ value: v, label: RECEIPT_LABEL[v] }))} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>
      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={PackageCheck} title="Nothing here" description="Receipts appear when you confirm a purchase order." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Receipt</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.number}</TableCell>
                  <TableCell>
                    {seesOrders ? (
                      <Link href={`/inventory/purchase/${r.purchaseOrderId}`} className="hover:underline">
                        {r.purchaseOrderNumber}
                      </Link>
                    ) : (
                      r.purchaseOrderNumber
                    )}
                  </TableCell>
                  <TableCell>{r.vendorName ?? '—'}</TableCell>
                  <TableCell className="text-sm">
                    {r.lines.map((l) => (
                      <span key={l.id} className="block">
                        {l.label} · {formatQty(r.status === 'DONE' ? l.received : l.expected)} {l.unit}
                      </span>
                    ))}
                    {r.location && <span className="text-muted-foreground text-xs">Put in {r.location}</span>}
                  </TableCell>
                  <TableCell><ReceiptStatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {r.status === 'READY' && (
                      <>
                        <Button size="sm" onClick={() => setReceiving(r)}>Receive</Button>{' '}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={cancel.isPending}
                          onClick={() =>
                            cancel.mutate(r.id, {
                              onSuccess: () => toast.success('Receipt cancelled'),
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
      {receiving && <ReceiptDialog receipt={receiving} onClose={() => setReceiving(null)} />}
    </>
  );
}

export function ReceiptsView() {
  return (
    <PageBody>
      <PageHeader title="Receipts" description="Goods coming in from vendors. Validate one when the goods arrive." />
      <ReceiptsList />
    </PageBody>
  );
}

export function DeliveriesView() {
  return (
    <PageBody>
      <PageHeader title="Deliveries" description="Goods going out to customers. Validate one when the goods leave." />
      <DeliveriesList />
    </PageBody>
  );
}

export function MovesView() {
  const [moving, setMoving] = useState(false);
  return (
    <PageBody>
      <PageHeader
        title="Internal moves"
        description="Stock moved from one location to another."
        actions={<Button onClick={() => setMoving(true)}>Move stock</Button>}
      />
      <MovesList />
      {moving && <TransferDialog onClose={() => setMoving(false)} />}
    </PageBody>
  );
}
