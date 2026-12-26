'use client';

import {type DamageDto, formatSize} from '@vastu/contracts';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useCanOpen } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { useDamages, useUndoCutDamage, useUndoDamage } from '@/lib/api/inventory';
import { formatINR } from '@/lib/format';
import { formatQty } from '@/lib/stocks';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** Everything written off as damaged, from the warehouse and from customer returns. */
export function DamagedView() {
  // Stock links here with its own dates, and a product when one row is followed.
  const params = useSearchParams();
  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [productId, setProductId] = useState(params.get('product') ?? '');
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [undoing, setUndoing] = useState<DamageDto | null>(null);
  const search = useDebounced(typed.trim(), 250);
  const list = useDamages({ page, search, from: from || undefined, to: to || undefined, productId: productId || undefined });
  const undoStock = useUndoDamage();
  const undoPiece = useUndoCutDamage();
  const busy = undoStock.isPending || undoPiece.isPending;
  const seesStocks = useCanOpen('stocks');
  const rows = list.data?.items ?? [];
  const totalValue = list.data?.totalValue ?? null;

  function confirmUndo(d: DamageDto) {
    (d.piece ? undoPiece : undoStock).mutate(d.id, {
      onSuccess: () => {
        toast.success('Put back into stock');
        setUndoing(null);
      },
      onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
    });
  }

  return (
    <PageBody>
      <Link href="/warehouse/stock" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Stock
      </Link>
      <PageHeader title="Damaged" description="Written off from the warehouse, damaged cut pieces, and damaged units on customer returns. To add one, open the product and use Mark damaged, or Damaged on a cut piece." />
      <div className="flex flex-wrap items-end gap-2">
        <Input aria-label="Search damaged" placeholder="Search name, code or return" className="max-w-xs" value={typed} onChange={(e) => { setTyped(e.target.value); setPage(1); }} />
        <label className="text-muted-foreground text-xs">
          From
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </label>
        <label className="text-muted-foreground text-xs">
          To
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </label>
        {productId && (
          <Button variant="outline" size="sm" onClick={() => { setProductId(''); setPage(1); }}>Show all products</Button>
        )}
        {list.data && list.data.total > 0 && (
          <p className="ml-auto text-sm font-medium">
            {[list.data.totalQuantity > 0 ? `${formatQty(list.data.totalQuantity)} damaged` : '', list.data.totalPieces > 0 ? `${list.data.totalPieces} cut ${list.data.totalPieces === 1 ? 'piece' : 'pieces'} damaged` : ''].filter(Boolean).join(' · ')}{totalValue !== null && ` · ${formatINR(totalValue)} at cost`}
          </p>
        )}
      </div>

      <div className="bg-card overflow-x-auto rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={TriangleAlert} title="Nothing damaged" description="Nothing matches these filters." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>From</TableHead>
                <TableHead>By</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="whitespace-nowrap">{when(d.at)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {d.photo && (
                        <a href={d.photo.url} target="_blank" rel="noreferrer" aria-label={`Photo of ${d.code}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={d.photo.thumbUrl} alt="" className="size-10 rounded border object-cover" />
                        </a>
                      )}
                      <span>
                        {seesStocks ? <Link href={`/inventory/products/${d.productId}`} className="block font-medium hover:underline">{d.label}</Link> : <span className="block font-medium">{d.label}</span>}
                        <span className="text-muted-foreground text-xs">{d.code}</span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {d.piece ? `${d.piece.code} · ${formatSize(d.piece)}` : `${formatQty(d.quantity)} ${d.unit ?? ''}`}
                    {d.value !== null && <span className="text-muted-foreground block text-xs">{formatINR(d.value)}</span>}
                  </TableCell>
                  <TableCell>
                    {d.reason ?? '—'}
                    {d.note && <span className="text-muted-foreground block text-xs">{d.note}</span>}
                  </TableCell>
                  <TableCell>{d.source === 'CUSTOMER_RETURN' ? `Customer return ${d.returnNumber ?? ''}` : (d.location ?? 'Warehouse')}</TableCell>
                  <TableCell>{d.by?.name ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    {d.source !== 'CUSTOMER_RETURN' && seesStocks && <Button variant="outline" size="sm" onClick={() => setUndoing(d)}>Undo</Button>}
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

      {undoing && (
        <Dialog open onOpenChange={(o) => !o && !busy && setUndoing(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Undo this entry?</DialogTitle>
              <DialogDescription>
                {undoing.piece ? `${undoing.piece.code} goes back on the shelf` : `${formatQty(undoing.quantity)} of ${undoing.code} goes back into stock`} at {undoing.location}. Use this only for a wrong entry.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setUndoing(null)}>Cancel</Button>
              <Button disabled={busy} onClick={() => confirmUndo(undoing)}>Put it back</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </PageBody>
  );
}
