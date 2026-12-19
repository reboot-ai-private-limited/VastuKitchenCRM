'use client';

import { MOVE_LABEL } from '@vastu/contracts';
import { ArrowLeft, Pencil, Scale } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useProduct, useProductMoves, useProductStock } from '@/lib/api/inventory';
import { formatINR } from '@/lib/format';
import { formatQty } from '@/lib/stocks';
import { cn } from '@/lib/utils';
import { CountDialog } from './count-dialog';
import { ForecastPanel } from './forecast-panel';
import { LevelBadge } from './level-badge';
import { ProductDialog } from './product-dialog';
import { HistoryLink } from './history-link';

type Tab = 'history' | 'locations' | 'forecast';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function ProductDetailView({ productId }: { productId: string }) {
  const product = useProduct(productId);
  const stock = useProductStock(productId);
  const [tab, setTab] = useState<Tab>('history');
  const [page, setPage] = useState(1);
  const moves = useProductMoves(productId, page);
  const [editing, setEditing] = useState(false);
  const [counting, setCounting] = useState(false);

  if (product.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (product.isError) return <ErrorState error={product.error} onRetry={() => product.refetch()} />;
  const p = product.data;

  return (
    <PageBody>
      <Link href="/inventory/products" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Products
      </Link>
      <PageHeader
        title={p.name}
        description={[p.categoryName, p.vendorName && `Vendor: ${p.vendorName}`].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <HistoryLink search={p.name} />
            <Button variant="outline" onClick={() => setCounting(true)} disabled={!stock.data}>
              <Scale /> Recount
            </Button>
            <Button onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-4">
        {p.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image.url} alt={p.name} className="size-24 rounded-lg border object-cover" />
        )}
        <div className="space-y-1">
          <p className="text-2xl font-semibold tabular-nums">
            {formatQty(p.onHand)} <span className="text-muted-foreground text-base font-normal">{p.unitShort}</span>
          </p>
          <div className="flex items-center gap-2 text-sm">
            <LevelBadge level={p.level} />
            <span className="text-muted-foreground">Low at {formatQty(p.minLevel)}</span>
          </div>
          <p className="text-muted-foreground text-sm">
            {p.salePrice != null ? `Sells for ${formatINR(p.salePrice)}` : 'No selling price'}
            {p.gstPercent != null && ` + ${p.gstPercent}% GST`}
          </p>
        </div>
      </div>

      <div className="bg-card overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Variant</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Size / colour / dimension</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">On hand</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.variants.map((v) => (
              <TableRow key={v.id} className={cn(v.archived && 'text-muted-foreground')}>
                <TableCell className="font-medium">
                  <span className="flex items-center gap-2">
                    {(v.image ?? p.image) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={(v.image ?? p.image)!.thumbUrl} alt="" className="size-8 rounded border object-cover" />
                    )}
                    {v.code}
                    {v.archived && <span className="text-xs">(archived)</span>}
                  </span>
                </TableCell>
                <TableCell>{v.brandName ?? '—'}</TableCell>
                <TableCell>{[v.size, v.color, v.dimension].filter(Boolean).join(' · ') || '—'}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {v.effectiveSalePrice != null ? formatINR(v.effectiveSalePrice) : '—'}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(v.onHand)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div role="tablist" className="flex gap-1 border-b">
        {(['history', 'locations', 'forecast'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              tab === t ? 'border-primary' : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            {t === 'history' ? 'History' : t === 'locations' ? 'Locations' : 'Forecast'}
          </button>
        ))}
      </div>

      {tab === 'forecast' ? (
        <ForecastPanel productId={productId} />
      ) : tab === 'locations' ? (
        <div className="bg-card overflow-hidden rounded-xl border">
          {stock.isError ? (
            <ErrorState error={stock.error} onRetry={() => stock.refetch()} />
          ) : (stock.data?.length ?? 0) === 0 ? (
            <p className="text-muted-foreground p-6 text-center text-sm">Nothing is kept anywhere yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Variant</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stock.data?.map((s) => (
                  <TableRow key={`${s.variantId}-${s.locationId}`}>
                    <TableCell className="font-medium">{s.location}</TableCell>
                    <TableCell>{s.variantCode}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(s.quantity)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ) : (
        <div className="bg-card overflow-hidden rounded-xl border">
          {moves.isError ? (
            <ErrorState error={moves.error} onRetry={() => moves.refetch()} />
          ) : (moves.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground p-6 text-center text-sm">No stock has moved yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead>Variant</TableHead>
                  <TableHead>From → to</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {moves.data?.items.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap">{when(m.at)}</TableCell>
                    <TableCell>
                      {MOVE_LABEL[m.type]}
                      {m.note && <span className="text-muted-foreground block text-xs">{m.note}</span>}
                    </TableCell>
                    <TableCell>{m.variantCode ?? '—'}</TableCell>
                    <TableCell className="text-sm">
                      {m.fromLocation ?? 'Outside'} → {m.toLocation ?? 'Outside'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(m.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(m.balanceAfter)}</TableCell>
                    <TableCell>{m.by?.name ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
      {tab === 'history' && moves.data && moves.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {moves.data.page} of {moves.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= moves.data.totalPages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}

      {editing && <ProductDialog key={p.updatedAt} product={p} onClose={() => setEditing(false)} />}
      {counting && stock.data && <CountDialog product={p} stock={stock.data} onClose={() => setCounting(false)} />}
    </PageBody>
  );
}
