'use client';

import { MOVE_LABEL, formatPacks, variantBits } from '@vastu/contracts';
import { ArrowLeft, Pencil, Scale, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody } from '@/components/common/page-header';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { CountDialog } from './count-dialog';
import { DamageDialog } from './damage-dialog';
import { ForecastPanel } from './forecast-panel';
import { LevelBadge } from './level-badge';
import { ProductDialog } from './product-dialog';
import { HistoryLink } from './history-link';


const TABS = [
  { id: 'variants', label: 'Variants' },
  { id: 'locations', label: 'Locations' },
  { id: 'forecast', label: 'Forecast' },
  { id: 'history', label: 'History' },
] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function ProductDetailView({ productId }: { productId: string }) {
  const router = useRouter();
  const product = useProduct(productId);
  const stock = useProductStock(productId);
  const [page, setPage] = useState(1);
  const moves = useProductMoves(productId, page);
  const [editing, setEditing] = useState(false);
  const [counting, setCounting] = useState(false);
  const [damaging, setDamaging] = useState<{ initial?: { variantId: string; locationId: string; quantity: string } } | null>(null);

  if (product.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (product.isError) return <ErrorState error={product.error} onRetry={() => product.refetch()} />;
  const p = product.data;
  // One plain kind (no size, colour, dimension or brand): there is nothing to list, so no Variants tab.
  const plain = p.variants.length === 1 && !p.variants[0]!.size && !p.variants[0]!.color && !p.variants[0]!.dimension && !p.variants[0]!.thickness && !p.variants[0]!.length && !p.variants[0]!.width && !p.variants[0]!.height && !p.variants[0]!.brandName;
  const tabs = TABS.filter((t) => !(plain && t.id === 'variants'));
  const sub = [p.categoryName, p.vendorName && `Vendor: ${p.vendorName}`, `Counted in ${p.unitShort}`].filter(Boolean).join(' · ');

  return (
    <PageBody>
      {/* Back to wherever this was opened from: Stock, Products, a report. */}
      <button type="button" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm" onClick={() => (window.history.length > 1 ? router.back() : router.push('/inventory/products'))}>
        <ArrowLeft className="size-4" /> Back
      </button>

      <section className="bg-card flex flex-wrap items-start gap-4 rounded-xl border p-4">
        {p.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image.url} alt={p.name} className="size-20 rounded-lg border object-cover" />
        ) : (
          <div className="bg-muted size-20 rounded-lg border" aria-hidden />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h1 className="text-xl font-semibold">{p.name}</h1>
            <p className="text-muted-foreground text-sm">{sub}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {p.salePrice != null && <span className="bg-muted rounded-md px-2 py-0.5">Sells {formatINR(p.salePrice)}</span>}
            {p.gstPercent != null && <span className="bg-muted rounded-md px-2 py-0.5">GST {p.gstPercent}%</span>}
            <span className="bg-muted rounded-md px-2 py-0.5">Low at {formatQty(p.minLevel)}</span>
          </div>
        </div>
        <div className="space-y-2 text-right">
          <p className="text-2xl font-semibold tabular-nums">
            {formatQty(p.onHand)} <span className="text-muted-foreground text-base font-normal">{p.unitShort}</span>
          </p>
          <LevelBadge level={p.level} />
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={() => setDamaging({})} disabled={!stock.data}>
              <TriangleAlert /> Mark damaged
            </Button>
            <Button variant="outline" size="sm" onClick={() => setCounting(true)} disabled={!stock.data}>
              <Scale /> Recount
            </Button>
            <Button size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          </div>
        </div>
      </section>

      <Tabs defaultValue={plain ? 'locations' : 'variants'}>
        <TabsList variant="line" className="h-auto border-b">
          {tabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="px-3 py-2">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="variants" className="pt-3">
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
                    <TableCell>{variantBits({ ...v, brandName: null }).join(' · ') || '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.effectiveSalePrice != null ? formatINR(v.effectiveSalePrice) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQty(v.onHand)}
                      {formatPacks(v.onHand, v.packs) && <span className="text-muted-foreground block text-xs">{formatPacks(v.onHand, v.packs)}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="locations" className="pt-3">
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
        </TabsContent>

        <TabsContent value="forecast" className="pt-3">
          <ForecastPanel productId={productId} />
        </TabsContent>

        <TabsContent value="history" className="space-y-4 pt-3">
          <div className="flex justify-end">
            <HistoryLink search={p.name} />
          </div>
          {moves.isError ? (
            <ErrorState error={moves.error} onRetry={() => moves.refetch()} />
          ) : (moves.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">No stock has moved yet.</p>
          ) : (
            <ol className="border-border relative ml-2 space-y-5 border-l pl-6">
              {moves.data?.items.map((m) => (
                <li key={m.id} className="relative">
                  <span className="bg-primary ring-background absolute top-1.5 -left-[1.9rem] size-2.5 rounded-full ring-4" aria-hidden />
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="font-medium">
                      {MOVE_LABEL[m.type]}
                      {m.variantCode && <span className="text-muted-foreground font-normal"> · {m.variantCode}</span>}
                    </p>
                    <p className="text-muted-foreground text-xs whitespace-nowrap">{when(m.at)}</p>
                  </div>
                  <p className="text-sm">
                    <span className="tabular-nums">{formatQty(m.quantity)} {p.unitShort}</span>
                    <span className="text-muted-foreground"> · {m.fromLocation ?? 'Outside'} → {m.toLocation ?? 'Outside'}</span>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Balance {formatQty(m.balanceAfter)}
                    {m.by?.name && ` · by ${m.by.name}`}
                    {m.note && ` · ${m.note}`}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {moves.data && moves.data.totalPages > 1 && (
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
        </TabsContent>
      </Tabs>

      {editing && <ProductDialog key={p.updatedAt} product={p} onClose={() => setEditing(false)} />}
      {counting && stock.data && <CountDialog product={p} stock={stock.data} onClose={() => setCounting(false)} onDamaged={(initial) => { setCounting(false); setDamaging({ initial }); }} />}
      {damaging && stock.data && <DamageDialog product={p} stock={stock.data} initial={damaging.initial} onClose={() => setDamaging(null)} />}
    </PageBody>
  );
}
