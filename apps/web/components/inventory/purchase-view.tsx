'use client';

import { PO_STATUSES, PO_STATUS_LABEL, type OrderSource, type PoStatus } from '@vastu/contracts';
import { Plus, ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useInventoryOptions, usePurchaseOrders } from '@/lib/api/inventory';
import { formatINRWithPaise as formatINR } from '@/lib/format';
import { StatusFilter } from './status-filter';
import { ProjectCell, SOURCE_OPTIONS } from './project-source';
import { PoStatusBadge } from './po-status-badge';

export function PurchaseView() {
  const [status, setStatus] = useState<PoStatus | null>(null);
  const [source, setSource] = useState<OrderSource | null>(null);
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const options = useInventoryOptions();
  const list = usePurchaseOrders({ page, status, search, source });
  const rows = list.data?.items ?? [];

  return (
    <PageBody>
      <PageHeader
        title="Purchase"
        description="Quotations to vendors. Confirm one and its receipt appears under Warehouse → Receipts."
        actions={
          options.data?.allowStandalonePurchase === false ? undefined : (
            <Button asChild>
              <Link href="/inventory/purchase/new">
                <Plus /> New quotation
              </Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search orders"
          placeholder="Search number, vendor or customer"
          className="max-w-xs"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setPage(1);
          }}
        />
        <StatusFilter value={status} options={PO_STATUSES.map((v) => ({ value: v, label: PO_STATUS_LABEL[v] }))} onChange={(v) => { setStatus(v); setPage(1); }} />
        <StatusFilter allLabel="All sources" value={source} options={SOURCE_OPTIONS} onChange={(v) => { setSource(v); setPage(1); }} />
      </div>
      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="No purchase orders" description="Make a quotation to a vendor to start." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Expected</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">
                    <Link href={`/inventory/purchase/${o.id}`} className="hover:underline">
                      {o.number}
                    </Link>
                  </TableCell>
                  <TableCell>{o.vendor.name}</TableCell>
                  <TableCell>
                    <ProjectCell source={o.source} projectId={o.projectId} projectName={o.projectName} />
                  </TableCell>
                  <TableCell>{o.expectedDate ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.status === 'CLOSED_SHORT' ? (
                      <>
                        {formatINR(o.receivedTotal)} <span className="text-muted-foreground text-xs">of {formatINR(o.total)}</span>
                      </>
                    ) : (
                      formatINR(o.total)
                    )}
                  </TableCell>
                  <TableCell>
                    <PoStatusBadge status={o.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {list.data.page} of {list.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </PageBody>
  );
}
