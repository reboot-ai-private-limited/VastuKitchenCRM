'use client';

import { PO_STATUSES, PO_STATUS_LABEL, type PoStatus } from '@vastu/contracts';
import { ArrowLeft, ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useInventoryOptions, useMasters, usePurchaseOrders, useVendorOverview } from '@/lib/api/inventory';
import { formatINRWithPaise as formatINR } from '@/lib/format';
import { formatQty } from '@/lib/stocks';
import { DownloadMenu } from './download-menu';
import { HistoryLink } from './history-link';
import { MasterDialog } from './masters-view';
import { PoStatusBadge } from './po-status-badge';
import { StatusFilter } from './status-filter';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium' });

/** One vendor: contact, what we have bought, the price of each product over time, and its orders. */
export function VendorDetailView({ vendorId }: { vendorId: string }) {
  const vendors = useMasters('vendor', { includeArchived: true });
  const overview = useVendorOverview(vendorId);
  const options = useInventoryOptions();
  const [editing, setEditing] = useState(false);
  const vendor = vendors.data?.items.find((v) => v.id === vendorId);

  if (vendors.isPending || overview.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (vendors.isError) return <ErrorState error={vendors.error} onRetry={() => vendors.refetch()} />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => overview.refetch()} />;
  if (!vendor) return <ErrorState error={new Error('Vendor not found.')} />;
  const o = overview.data;

  return (
    <PageBody>
      <Link href="/inventory/vendors" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Vendors
      </Link>

      <section className="bg-card flex flex-wrap items-start justify-between gap-4 rounded-xl border p-4">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-semibold">
            {vendor.name}
            {vendor.archived && <span className="text-muted-foreground ml-2 text-sm font-normal">(archived)</span>}
          </h1>
          <p className="text-muted-foreground text-sm">{[vendor.phone, vendor.gstin && `GSTIN ${vendor.gstin}`].filter(Boolean).join(' · ') || 'No contact details yet'}</p>
          {vendor.address && <p className="text-muted-foreground text-sm">{vendor.address}</p>}
        </div>
        <div className="flex gap-2">
          <DownloadMenu path={`/inventory/vendors/${vendor.id}/download`} label="Statement" name={`vendor-${vendor.name.replace(/\W+/g, '-')}`} />
          <HistoryLink search={vendor.name} />
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          {options.data?.allowStandalonePurchase !== false && !vendor.archived && (
            <Button size="sm" asChild>
              <Link href={`/inventory/purchase/new?vendor=${vendor.id}`}>
                <Plus /> New quotation
              </Link>
            </Button>
          )}
        </div>
      </section>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Orders', String(o.orders)],
          ['Still open', String(o.openOrders)],
          ['Bought so far', formatINR(o.valueBought)],
          ['Still to receive', formatQty(o.toReceive)],
        ].map(([k, v]) => (
          <div key={k} className="bg-card rounded-xl border p-3">
            <dt className="text-muted-foreground text-xs">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <Tabs defaultValue="orders">
        <TabsList variant="line" className="h-auto border-b">
          <TabsTrigger value="orders" className="px-3 py-2">Purchase orders</TabsTrigger>
          <TabsTrigger value="prices" className="px-3 py-2">Products and prices</TabsTrigger>
        </TabsList>
        <TabsContent value="orders" className="space-y-4 pt-3">
          <VendorOrders vendorId={vendorId} />
        </TabsContent>
        <TabsContent value="prices" className="pt-3">
          <Prices prices={o.prices} />
        </TabsContent>
      </Tabs>

      {editing && <MasterDialog key={vendor.id} kind="vendor" master={vendor} onClose={() => setEditing(false)} />}
    </PageBody>
  );
}

function VendorOrders({ vendorId }: { vendorId: string }) {
  const [status, setStatus] = useState<PoStatus | null>(null);
  const [page, setPage] = useState(1);
  const list = usePurchaseOrders({ page, status, search: '', vendorId });
  const rows = list.data?.items ?? [];
  return (
    <>
      <StatusFilter value={status} options={PO_STATUSES.map((v) => ({ value: v, label: PO_STATUS_LABEL[v] }))} onChange={(v) => { setStatus(v); setPage(1); }} />
      <div className="bg-card overflow-x-auto rounded-xl border">
        {list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground p-6 text-center text-sm">{list.isPending ? 'Loading…' : 'No orders for this vendor.'}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Ordered</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const ordered = p.lines.reduce((n, l) => n + l.quantity, 0);
                const got = p.lines.reduce((n, l) => n + l.receivedQuantity, 0);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <Link href={`/inventory/purchase/${p.id}`} className="hover:underline">{p.number}</Link>
                    </TableCell>
                    <TableCell>{day(p.createdAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(ordered)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(got)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.status === 'QUOTATION' || p.status === 'CANCELLED' ? '—' : formatQty(Math.max(0, ordered - got))}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.status === 'CLOSED_SHORT' ? (
                        <>
                          {formatINR(p.receivedTotal)} <span className="text-muted-foreground text-xs">of {formatINR(p.total)}</span>
                        </>
                      ) : (
                        formatINR(p.total)
                      )}
                    </TableCell>
                    <TableCell><PoStatusBadge status={p.status} /></TableCell>
                  </TableRow>
                );
              })}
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
    </>
  );
}

function Prices({ prices }: { prices: import('@vastu/contracts').VendorPriceDto[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (prices.length === 0) {
    return <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">Nothing bought yet. Prices appear once an order is confirmed.</p>;
  }
  return (
    <div className="bg-card overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Last price</TableHead>
            <TableHead className="text-right">Lowest</TableHead>
            <TableHead className="text-right">Highest</TableHead>
            <TableHead className="text-right">Bought</TableHead>
            <TableHead>Last bought</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {prices.map((p) => (
            <Fragment key={p.variantId}>
              <TableRow className="cursor-pointer" onClick={() => setOpen(open === p.variantId ? null : p.variantId)}>
                <TableCell className="max-w-72 font-medium">
                  <span className="flex items-center gap-1.5">
                    {open === p.variantId ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                    <span className="truncate" title={p.label}>{p.label}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(p.lastPrice)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(p.minPrice)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(p.maxPrice)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(p.totalQuantity)} {p.unit}</TableCell>
                <TableCell>{day(p.lastAt)}</TableCell>
              </TableRow>
              {open === p.variantId &&
                p.history.map((h) => (
                  <TableRow key={`${p.variantId}-${h.poId}-${h.at}`} className="bg-muted/40 text-sm">
                    <TableCell className="pl-9">
                      <Link href={`/inventory/purchase/${h.poId}`} className="hover:underline">{h.poNumber}</Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(h.unitPrice)}</TableCell>
                    <TableCell />
                    <TableCell />
                    <TableCell className="text-right tabular-nums">{formatQty(h.quantity)}</TableCell>
                    <TableCell>{day(h.at)}</TableCell>
                  </TableRow>
                ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
