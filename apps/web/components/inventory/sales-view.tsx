'use client';

import { SO_STATUSES, SO_STATUS_LABEL, type OrderSource, type SoStatus } from '@vastu/contracts';
import { Plus, Truck } from 'lucide-react';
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
import { useInventoryOptions, useSalesOrders } from '@/lib/api/inventory';
import { formatINR } from '@/lib/format';
import { StatusFilter } from './status-filter';
import { ProjectCell, SOURCE_OPTIONS } from './project-source';
import { SoStatusBadge } from './po-status-badge';

export function SalesView() {
  const [status, setStatus] = useState<SoStatus | null>(null);
  const [source, setSource] = useState<OrderSource | null>(null);
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const options = useInventoryOptions();
  const list = useSalesOrders({ page, status, search, source });
  const rows = list.data?.items ?? [];

  return (
    <PageBody>
      <PageHeader
        title="Sales"
        description="Quotations to customers. Confirm one and stock is set aside; its delivery appears under Warehouse → Deliveries."
        actions={
          options.data?.allowStandaloneSales === false ? undefined : (
            <Button asChild>
              <Link href="/inventory/sales/new">
                <Plus /> New quotation
              </Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search sales orders"
          placeholder="Search number or customer"
          className="max-w-xs"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setPage(1);
          }}
        />
        <StatusFilter value={status} options={SO_STATUSES.map((v) => ({ value: v, label: SO_STATUS_LABEL[v] }))} onChange={(v) => { setStatus(v); setPage(1); }} />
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
          <EmptyState icon={Truck} title="No sales orders" description="Make a quotation for a customer to start." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Delivery by</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">
                    <Link href={`/inventory/sales/${o.id}`} className="hover:underline">
                      {o.number}
                    </Link>
                  </TableCell>
                  <TableCell>{o.customer.name}</TableCell>
                  <TableCell>
                    <ProjectCell source={o.source} projectId={o.projectId} projectName={o.projectName} />
                  </TableCell>
                  <TableCell>{o.deliveryDate ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.status === 'CLOSED_SHORT' ? (
                      <>
                        {formatINR(o.deliveredTotal)} <span className="text-muted-foreground text-xs">of {formatINR(o.total)}</span>
                      </>
                    ) : (
                      formatINR(o.total)
                    )}
                  </TableCell>
                  <TableCell>
                    <SoStatusBadge status={o.status} />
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
