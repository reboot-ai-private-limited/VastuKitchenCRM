'use client';

import type { ReturnKind } from '@vastu/contracts';
import { Undo2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCancelReturn, useMayReturn, useReturns } from '@/lib/api/returns';
import type { StockListFilters } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium' });

/** Returns of one kind, with filters: shown on Receipts (from customers) and Deliveries (to vendors). */
export function ReturnsList({ kind, filters }: { kind: ReturnKind; filters: StockListFilters }) {
  const [page, setPage] = useState(1);
  // Cancelling moves stock, so it takes a second click.
  const [confirming, setConfirming] = useState<string | null>(null);
  const may = useMayReturn()[kind];
  const list = useReturns({ ...filters, page, kind });
  const cancel = useCancelReturn();
  const rows = list.data?.items ?? [];
  const customer = kind === 'CUSTOMER';
  return (
    <>
      <div className="bg-card overflow-x-auto rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Undo2} title="No returns" description="Returns you record, or that match these filters, show here." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Return</TableHead>
                <TableHead>{customer ? 'Customer / project' : 'Vendor'}</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>By</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.status === 'CANCELLED' ? 'text-muted-foreground' : undefined}>
                  <TableCell>
                    <span className="font-medium">{r.number}</span>
                    <span className="text-muted-foreground block text-xs">{r.orderNumber}</span>
                  </TableCell>
                  <TableCell>
                    {r.partyName}
                    {r.projectName && <span className="text-muted-foreground block text-xs">{r.projectName}</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.lines.map((l, i) => (
                      <span key={i} className={r.status === 'CANCELLED' ? 'block line-through' : 'block'}>
                        {l.label} · {formatQty(l.quantity)} {l.unit}
                        {l.damaged > 0 && ` · ${formatQty(l.damaged)} damaged`}
                        {l.location && <span className="text-muted-foreground"> · {l.location}</span>}
                      </span>
                    ))}
                    {r.reason && <span className="text-muted-foreground block text-xs">{r.reason}</span>}
                    {r.replacementNumber && <span className="text-muted-foreground block text-xs">Replacement: {r.replacementNumber}</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.by?.name ?? '—'}
                    <span className="text-muted-foreground block text-xs">{day(r.at)}</span>
                    {r.status === 'CANCELLED' && <span className="block text-xs">Cancelled by {r.cancelledBy?.name ?? '—'}</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {r.status === 'DONE' && may && (
                      <Button
                        size="sm"
                        variant={confirming === r.id ? 'destructive' : 'ghost'}
                        disabled={cancel.isPending}
                        onBlur={() => setConfirming(null)}
                        onClick={() => {
                          if (confirming !== r.id) return setConfirming(r.id);
                          setConfirming(null);
                          cancel.mutate(r.id, {
                            onSuccess: () => toast.success(`${r.number} cancelled`),
                            onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not cancel.'),
                          });
                        }}
                      >
                        {confirming === r.id ? 'Yes, undo it' : 'Cancel entry'}
                      </Button>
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
          <Button variant="outline" size="sm" disabled={list.data.page <= 1} onClick={() => setPage(list.data!.page - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {list.data.page} of {list.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={list.data.page >= list.data.totalPages} onClick={() => setPage(list.data!.page + 1)}>
            Next
          </Button>
        </div>
      )}
    </>
  );
}
