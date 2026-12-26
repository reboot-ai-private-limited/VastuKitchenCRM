'use client';

import { type ProductDto, formatPacks } from '@vastu/contracts';
import { Boxes, FileUp, Plus, Scissors, Search } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useCanEdit } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { useMasters, useProducts, useUnmarkCuttable, PRODUCT_PAGE_SIZES} from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { CuttableDialog } from './cuttable-dialog';
import { ImportStockDialog } from './import-stock-dialog';
import { LevelBadge } from './level-badge';
import { ProductDialog } from './product-dialog';

const PAGE_SIZE_KEY = 'vk.products.pageSize';

export function ProductsView() {
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [lowOnly, setLowOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [sizeMissing, setSizeMissing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  // The cut pieces dialogs link here with ?cut=1.
  const [marking, setMarking] = useState(useSearchParams().get('cut') === '1');
  const search = useDebounced(typed.trim(), 250);
  const categories = useMasters('category');
  const [pageSize, setPageSize] = useState<number>(PRODUCT_PAGE_SIZES[0]);
  // Read after the first render: the server has no browser to ask.
  useEffect(() => {
    const kept = Number(localStorage.getItem(PAGE_SIZE_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (PRODUCT_PAGE_SIZES.some((n) => n === kept)) setPageSize(kept);
  }, []);
  const list = useProducts({ page, pageSize, search, categoryId, lowOnly, includeArchived: showArchived, sizeMissing });
  const rows = list.data?.items ?? [];
  const mayEdit = useCanEdit('stocks');
  const unmark = useUnmarkCuttable();
  // The product is kept, so ticks stay while paging and searching.
  const [ticked, setTicked] = useState(new Map<string, ProductDto>());
  const [bulk, setBulk] = useState<'cut' | 'uncut' | null>(null);
  const tick = (products: ProductDto[], on: boolean) => {
    const next = new Map(ticked);
    for (const p of products) {
      if (!on) next.delete(p.id);
      else if (next.size < 200) next.set(p.id, p);
    }
    setTicked(next);
  };

  function stopCutting() {
    unmark.mutate(
      { productIds: [...ticked.keys()] },
      {
        onSuccess: ({ unmarked, skipped }) => {
          toast.success(`${unmarked} ${unmarked === 1 ? 'product' : 'products'} can no longer be cut`);
          if (skipped.length) toast.warning(`Left as they are, still being cut: ${skipped.join(', ')}`, { duration: 10_000 });
          setTicked(new Map());
          setBulk(null);
        },
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }
  const narrowed = search !== '' || categoryId !== null || lowOnly || sizeMissing;

  return (
    <PageBody>
      <PageHeader
        title="Products"
        description="Everything you keep, buy and sell, with its variants and where it is."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setMarking(true)}>
              <Scissors /> Cut lengths
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <FileUp /> Import
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add product
            </Button>
          </div>
        }
      />
      {marking && <CuttableDialog onClose={() => setMarking(false)} />}
      {bulk === 'cut' && <CuttableDialog initial={[...ticked.values()]} onMarked={() => setTicked(new Map())} onClose={() => setBulk(null)} />}
      {bulk === 'uncut' && (
        <Dialog open onOpenChange={(o) => !unmark.isPending && !o && setBulk(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Stop cutting {ticked.size} {ticked.size === 1 ? 'product' : 'products'}?</DialogTitle>
              <DialogDescription>They will be sold in full units only. Products with cut pieces in stock or unfinished cut orders are left as they are.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={unmark.isPending} onClick={() => setBulk(null)}>Cancel</Button>
              <Button disabled={unmark.isPending} onClick={stopCutting}>{unmark.isPending ? 'Saving…' : 'Cannot be cut'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {importing && <ImportStockDialog onClose={() => setImporting(false)} />}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" aria-hidden />
          <Input
            aria-label="Search products"
            placeholder="Search name or code"
            className="pl-8"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {(categories.data?.items.length ?? 0) > 0 && (
          <select
            aria-label="Category"
            className="border-input bg-background h-9 rounded-md border px-2 text-sm"
            value={categoryId ?? ''}
            onChange={(e) => {
              setCategoryId(e.target.value || null);
              setPage(1);
            }}
          >
            <option value="">All categories</option>
            {categories.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <Button
          variant={lowOnly ? 'default' : 'outline'}
          aria-pressed={lowOnly}
          onClick={() => {
            setLowOnly(!lowOnly);
            setPage(1);
          }}
        >
          Low only
        </Button>
        <Button
          variant={sizeMissing ? 'default' : 'outline'}
          aria-pressed={sizeMissing}
          onClick={() => {
            setSizeMissing(!sizeMissing);
            setPage(1);
          }}
        >
          Size missing
        </Button>
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>

      {ticked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{ticked.size} ticked</span>
          <Button size="sm" variant="outline" onClick={() => setBulk('cut')}>Can be cut</Button>
          <Button size="sm" variant="outline" onClick={() => setBulk('uncut')}>Cannot be cut</Button>
          <Button size="sm" variant="ghost" onClick={() => setTicked(new Map())}>Clear</Button>
        </div>
      )}

      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={narrowed ? 'Nothing matches' : 'No products yet'}
            description={
              narrowed
                ? 'Try a different search or clear the filters.'
                : 'Add a product, then keep its stock up to date through receipts and deliveries.'
            }
            action={
              narrowed ? undefined : (
                <Button onClick={() => setAdding(true)}>
                  <Plus /> Add product
                </Button>
              )
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {mayEdit && (
                  <TableHead className="w-10">
                    <input type="checkbox" aria-label="Tick every product on this page" checked={rows.every((p) => ticked.has(p.id))} onChange={(e) => tick(rows, e.target.checked)} />
                  </TableHead>
                )}
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Variants</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} className={p.archived ? 'text-muted-foreground' : undefined}>
                  {mayEdit && (
                    <TableCell>
                      <input type="checkbox" aria-label={`Tick ${p.name}`} checked={ticked.has(p.id)} onChange={(e) => tick([p], e.target.checked)} />
                    </TableCell>
                  )}
                  <TableCell>
                    <Link href={`/inventory/products/${p.id}`} className="flex items-center gap-3 font-medium hover:underline">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image.thumbUrl} alt="" className="size-9 rounded-md border object-cover" />
                      ) : (
                        <span className="bg-muted size-9 rounded-md border" aria-hidden />
                      )}
                      <span>
                        {p.name}
                        {p.canBeCut && <span className="bg-muted text-muted-foreground ml-2 rounded px-1.5 py-0.5 text-xs font-normal">Can be cut</span>}
                        {p.sizeMissing && <span className="bg-warning-soft text-warning ml-2 rounded px-1.5 py-0.5 text-xs font-normal">Size missing</span>}
                        <span className="text-muted-foreground block text-xs font-normal">
                          {p.variants.map((v) => v.code).slice(0, 3).join(', ')}
                          {p.variants.length > 3 && ` +${p.variants.length - 3}`}
                        </span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>{p.categoryName ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.variants.length}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(p.onHand)} {p.unitShort}
                    {p.variants.length === 1 && formatPacks(p.onHand, p.variants[0]!.packSize, p.packUnitName) && (
                      <span className="text-muted-foreground block text-xs">{formatPacks(p.onHand, p.variants[0]!.packSize, p.packUnitName)}</span>
                    )}
                  </TableCell>
                  <TableCell>{p.archived ? 'Archived' : <LevelBadge level={p.level} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.data && list.data.total > PRODUCT_PAGE_SIZES[0] && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="text-muted-foreground flex items-center gap-2">
            Rows per page
            <select
              className="border-input bg-background text-foreground h-8 rounded-md border px-2"
              value={pageSize}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPageSize(next);
                setPage(1);
                localStorage.setItem(PAGE_SIZE_KEY, String(next));
              }}
            >
              {PRODUCT_PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <span className="text-muted-foreground">
            Page {list.data.page} of {list.data.totalPages}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
      {adding && <ProductDialog product={null} onClose={() => setAdding(false)} />}
    </PageBody>
  );
}
