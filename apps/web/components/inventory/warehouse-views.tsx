'use client';

import { PackageCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { isPartialReceipt } from '@vastu/contracts';
import type { DeliveryStatus, ReceiptDto, ReceiptFilter } from '@vastu/contracts';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCanEdit, useCanOpen } from '@/lib/api/access';
import { useCancelReceipt, useReceipts, type StockListFilters } from '@/lib/api/inventory';
import { RECEIPT_LABEL } from '@/lib/inventory-status';
import { formatQty } from '@/lib/stocks';
import { StatusFilter } from './status-filter';
import { ReceiptStatusBadge } from './po-status-badge';
import { DELIVERY_FILTERS, DeliveriesList } from './deliveries-list';
import { StockFilterBar, useStockFilters } from './stock-filters';
import { MovesList } from './moves-list';
import { TransferDialog } from './transfer-dialog';
import { ReceiptDialog } from './receipt-dialog';
import { ReturnDialog } from './return-dialog';
import { ReturnsList } from './returns-list';
import { NewEntryDialog } from './new-entry-dialog';
import { useMayReturn, useMovementFilters, useReturnFilters } from '@/lib/api/returns';

const FILTERS: ReceiptFilter[] = ['READY', 'PARTIAL', 'FULL', 'CANCELLED'];

/** The page's Type filter. `?type=return` opens straight on the returns (links from an order). */
function useType(returnLabel: string, orderLabel: string, onChange: () => void) {
  const [returns, setReturns] = useState(useSearchParams().get('type') === 'return');
  const select = (
    <select
      aria-label="Type"
      className="border-input bg-card h-9 shrink-0 rounded-md border px-2 text-sm lg:!w-auto lg:!flex-none"
      value={returns ? 'return' : 'order'}
      onChange={(e) => {
        onChange();
        setReturns(e.target.value === 'return');
      }}
    >
      <option value="order">{orderLabel}</option>
      <option value="return">{returnLabel}</option>
    </select>
  );
  return { returns, select };
}

/** Goods coming in from vendors. */
function ReceiptsList({ filters, status }: { filters: StockListFilters; status: ReceiptFilter | null }) {
  const seesOrders = useCanOpen('stocks');
  const [page, setPage] = useState(1);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const [returning, setReturning] = useState<string | null>(null);
  const may = useMayReturn();
  const list = useReceipts({ ...filters, page, status });
  const cancel = useCancelReceipt();
  const rows = list.data?.items ?? [];

  return (
    <>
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
                  <TableCell><ReceiptStatusBadge status={r.status} partial={isPartialReceipt(r)} /></TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {r.status === 'DONE' && may.VENDOR && (
                      <Button size="sm" variant="ghost" onClick={() => setReturning(r.purchaseOrderId)}>Return</Button>
                    )}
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
      {returning && <ReturnDialog kind="VENDOR" orderId={returning} onClose={() => setReturning(null)} />}
    </>
  );
}

export function ReceiptsView() {
  const [adding, setAdding] = useState(false);
  const bar = useStockFilters();
  const [status, setStatus] = useState<ReceiptFilter | null>(null);
  // The other type has its own customers or vendors, so picks do not carry over.
  const type = useType('Customer returns', 'From vendor', bar.clear);
  const vendorOptions = useMovementFilters('receipts', !type.returns);
  const returnOptions = useReturnFilters('CUSTOMER', type.returns);
  const stocks = useCanEdit('stocks');
  const receipts = useCanEdit('receipts');
  return (
    <PageBody>
      <PageHeader
        title="Receipts"
        description="Goods coming in from vendors, and returns from customers."
        actions={stocks || receipts ? <Button onClick={() => setAdding(true)}>New receipt</Button> : undefined}
      />
      <StockFilterBar state={bar} options={(type.returns ? returnOptions : vendorOptions).data} partyLabel={type.returns ? 'customers' : 'vendors'} order={type.returns ? 'SO' : 'PO'}>
        {type.select}
        {!type.returns && <StatusFilter value={status} options={FILTERS.map((v) => ({ value: v, label: v === 'PARTIAL' ? 'Partially Received' : RECEIPT_LABEL[v === 'FULL' ? 'DONE' : v] }))} onChange={setStatus} />}
      </StockFilterBar>
      {type.returns ? (
        <ReturnsList key={JSON.stringify(bar.filters)} kind="CUSTOMER" filters={bar.filters} />
      ) : (
        // A new set of filters starts again from the first page.
        <ReceiptsList key={JSON.stringify([bar.filters, status])} filters={bar.filters} status={status} />
      )}
      {adding && <NewEntryDialog what="receipts" onClose={() => setAdding(false)} />}
    </PageBody>
  );
}

export function DeliveriesView() {
  const [adding, setAdding] = useState(false);
  const bar = useStockFilters();
  const [status, setStatus] = useState<DeliveryStatus | null>(null);
  const type = useType('Vendor returns', 'To customer', bar.clear);
  const customerOptions = useMovementFilters('deliveries', !type.returns);
  const returnOptions = useReturnFilters('VENDOR', type.returns);
  const stocks = useCanEdit('stocks');
  const deliveries = useCanEdit('deliveries');
  return (
    <PageBody>
      <PageHeader
        title="Deliveries"
        description="Goods going out to customers, and returns to vendors."
        actions={stocks || deliveries ? <Button onClick={() => setAdding(true)}>New delivery</Button> : undefined}
      />
      <StockFilterBar state={bar} options={(type.returns ? returnOptions : customerOptions).data} partyLabel={type.returns ? 'vendors' : 'customers'} order={type.returns ? 'PO' : 'SO'}>
        {type.select}
        {!type.returns && <StatusFilter value={status} options={DELIVERY_FILTERS} onChange={setStatus} />}
      </StockFilterBar>
      {type.returns ? (
        <ReturnsList key={JSON.stringify(bar.filters)} kind="VENDOR" filters={bar.filters} />
      ) : (
        <DeliveriesList key={JSON.stringify([bar.filters, status])} filters={bar.filters} status={status} />
      )}
      {adding && <NewEntryDialog what="deliveries" onClose={() => setAdding(false)} />}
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
