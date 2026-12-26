'use client';

import { formatPacks } from '@vastu/contracts';
import { Boxes, FileUp, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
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
import { useMasters, useProducts, PRODUCT_PAGE_SIZES} from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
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
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const search = useDebounced(typed.trim(), 250);
  const categories = useMasters('category');
  const [pageSize, setPageSize] = useState<number>(PRODUCT_PAGE_SIZES[0]);
  // Read after the first render: the server has no browser to ask.
  useEffect(() => {
    const kept = Number(localStorage.getItem(PAGE_SIZE_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (PRODUCT_PAGE_SIZES.some((n) => n === kept)) setPageSize(kept);
  }, []);
  const list = useProducts({ page, pageSize, search, categoryId, lowOnly, includeArchived: showArchived });
  const rows = list.data?.items ?? [];
  const narrowed = search !== '' || categoryId !== null || lowOnly;

  return (
    <PageBody>
      <PageHeader
        title="Products"
        description="Everything you keep, buy and sell, with its variants and where it is."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setImporting(true)}>
              <FileUp /> Import
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add product
            </Button>
          </div>
        }
      />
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
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>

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
                    {p.variants.length === 1 && formatPacks(p.onHand, p.variants[0]!.packs) && (
                      <span className="text-muted-foreground block text-xs">{formatPacks(p.onHand, p.variants[0]!.packs)}</span>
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
