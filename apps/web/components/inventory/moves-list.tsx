'use client';

import { ArrowLeftRight } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useTransfers } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';

/** Stock moved between locations, newest first. */
export function MovesList() {
  const [page, setPage] = useState(1);
  const list = useTransfers(page);
  const rows = list.data?.items ?? [];
  return (
    <>
      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={ArrowLeftRight} title="Nothing moved yet" description="Use “Move stock” to shift items between racks." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Move</TableHead>
                <TableHead>From → to</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>When</TableHead>
                <TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.number}</TableCell>
                  <TableCell className="text-sm">{t.from} → {t.to}</TableCell>
                  <TableCell className="text-sm">
                    {t.lines.map((l) => <span key={l.variantId} className="block">{l.label} · {formatQty(l.quantity)} {l.unit}</span>)}
                    {t.note && <span className="text-muted-foreground block text-xs">{t.note}</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{new Date(t.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</TableCell>
                  <TableCell>{t.by?.name ?? '—'}</TableCell>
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
    </>
  );
}
