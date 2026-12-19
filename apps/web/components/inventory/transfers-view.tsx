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
import { useCancelReceipt, useReceipts } from '@/lib/api/inventory';
import { RECEIPT_LABEL } from '@/lib/inventory-status';
import { formatQty } from '@/lib/stocks';
import { ReceiptStatusBadge } from './po-status-badge';
import { DeliveriesList } from './deliveries-list';
import { MovesList } from './moves-list';
import { TransferDialog } from './transfer-dialog';
import { ReceiptDialog } from './receipt-dialog';

const FILTERS: (ReceiptStatus | null)[] = ['READY', 'DONE', 'CANCELLED', null];

/** Goods coming in. Deliveries and internal moves join this list in the next steps. */
function ReceiptsList() {
  const [status, setStatus] = useState<ReceiptStatus | null>('READY');
  const [page, setPage] = useState(1);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const list = useReceipts({ page, status });
  const cancel = useCancelReceipt();
  const rows = list.data?.items ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((s) => (
          <Button key={s ?? 'all'} size="sm" variant={status === s ? 'default' : 'outline'} aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }}>
            {s ? RECEIPT_LABEL[s] : 'All'}
          </Button>
        ))}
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
                    <Link href={`/inventory/purchase/${r.purchaseOrderId}`} className="hover:underline">
                      {r.purchaseOrderNumber}
                    </Link>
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

/** Goods coming in (receipts), going out (deliveries), and moved between racks. */
export function TransfersView() {
  const [tab, setTab] = useState<'in' | 'out' | 'moves'>('in');
  const [moving, setMoving] = useState(false);
  const desc = {
    in: 'Receipts from vendors. Validate one when the goods arrive.',
    out: 'Deliveries to customers. Validate one when the goods leave.',
    moves: 'Stock moved from one location to another.',
  }[tab];
  return (
    <PageBody>
      <PageHeader
        title="Transfers"
        description={desc}
        actions={<Button variant="outline" onClick={() => setMoving(true)}>Move stock</Button>}
      />
      <div className="flex gap-2" role="group" aria-label="Kind of transfer">
        <Button size="sm" variant={tab === 'in' ? 'default' : 'outline'} aria-pressed={tab === 'in'} onClick={() => setTab('in')}>Receipts</Button>
        <Button size="sm" variant={tab === 'out' ? 'default' : 'outline'} aria-pressed={tab === 'out'} onClick={() => setTab('out')}>Deliveries</Button>
        <Button size="sm" variant={tab === 'moves' ? 'default' : 'outline'} aria-pressed={tab === 'moves'} onClick={() => setTab('moves')}>Moves</Button>
      </div>
      {tab === 'in' ? <ReceiptsList /> : tab === 'out' ? <DeliveriesList /> : <MovesList />}
      {moving && <TransferDialog onClose={() => { setMoving(false); setTab('moves'); }} />}
    </PageBody>
  );
}
