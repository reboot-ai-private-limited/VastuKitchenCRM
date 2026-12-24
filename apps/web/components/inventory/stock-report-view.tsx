'use client';

import { STOCK_REPORT_MOVEMENTS, STOCK_REPORT_SORTS, type StockReportMovement, type StockReportSort } from '@vastu/contracts';
import { BarChart3, TriangleAlert } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DateRangePicker, type DayRange } from '@/components/ui/date-range-picker';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebounced } from '@/hooks/use-debounced';
import { useCanOpen } from '@/lib/api/access';
import { useMasters, useStockReport } from '@/lib/api/inventory';
import { DownloadMenu } from './download-menu';
import { ForecastTable } from './forecast-table';
import { RegisterDownload } from './register-download';

const SORT_LABELS: Record<StockReportSort, string> = { name: 'Sort: name', mostOut: 'Most out first', mostIn: 'Most in first' };
const MOVEMENT_LABELS: Record<StockReportMovement, string> = { all: 'All movement', onlyIn: 'Only in', onlyOut: 'Only out', damaged: 'Damaged' };
const oneOf = <T extends string>(list: readonly T[], value: string | null): T => list.find((x) => x === value) ?? list[0]!;
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** The stock report: what is here now, what is promised, what is coming, and what moved in the period. */
export function StockReportView() {
  // The filters live in the address too, so coming back from a product finds them as they were.
  const params = useSearchParams();
  const [range, setRange] = useState<DayRange>(() => ({ from: params.get('from') ?? today(), to: params.get('to') ?? today() }));
  const [drafts, setDrafts] = useState(params.get('drafts') === '1');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [page, setPage] = useState(Math.max(1, Number(params.get('page')) || 1));
  const [categoryId, setCategoryId] = useState(params.get('category') ?? '');
  const categories = useMasters('category');
  const [sort, setSort] = useState(() => oneOf(STOCK_REPORT_SORTS, params.get('sort')));
  const [movement, setMovement] = useState(() => oneOf(STOCK_REPORT_MOVEMENTS, params.get('movement')));
  const seesStocks = useCanOpen('stocks');
  const search = useDebounced(typed.trim(), 250);
  const report = useStockReport({ from: range.from, to: range.to, includeDrafts: drafts, search, categoryId: categoryId || undefined, sort: sort === 'name' ? undefined : sort, movement: movement === 'all' ? undefined : movement, page });
  const rows = report.data?.items ?? [];
  useEffect(() => {
    const q = new URLSearchParams();
    if (search) q.set('q', search);
    if (categoryId) q.set('category', categoryId);
    if (sort !== 'name') q.set('sort', sort);
    if (movement !== 'all') q.set('movement', movement);
    if (page > 1) q.set('page', String(page));
    if (drafts) q.set('drafts', '1');
    if (range.from !== today()) q.set('from', range.from);
    if (range.to !== today()) q.set('to', range.to);
    window.history.replaceState(null, '', q.size > 0 ? `?${q}` : window.location.pathname);
  }, [search, categoryId, sort, movement, page, drafts, range.from, range.to]);

  return (
    <PageBody>
      <PageHeader title="Stock" actions={<div className="flex flex-wrap items-center gap-2"><Button variant="outline" asChild><Link href={`/warehouse/damaged?from=${range.from}&to=${range.to}`}><TriangleAlert /> Damaged</Link></Button><RegisterDownload /><DownloadMenu path="/inventory/report/download" query={{ from: range.from, to: range.to, search: search || undefined, categoryId: categoryId || undefined, sort: sort === 'name' ? undefined : sort, movement: movement === 'all' ? undefined : movement, includeDrafts: drafts }} label="Download report" name={`stock-report-${range.from}`} /></div>} />
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search products" placeholder="Search name or code" className="max-w-xs" value={typed} onChange={(e) => { setTyped(e.target.value); setPage(1); }} />
        {(categories.data?.items.length ?? 0) > 0 && (
          <select aria-label="Category" className="border-input bg-background h-9 rounded-md border px-2 text-sm" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}>
            <option value="">All categories</option>
            {categories.data?.items.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
        <select aria-label="Sort" className="border-input bg-background h-9 rounded-md border px-2 text-sm" value={sort} onChange={(e) => { setSort(oneOf(STOCK_REPORT_SORTS, e.target.value)); setPage(1); }}>
          {STOCK_REPORT_SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
        </select>
        <select aria-label="Movement" className="border-input bg-background h-9 rounded-md border px-2 text-sm" value={movement} onChange={(e) => { setMovement(oneOf(STOCK_REPORT_MOVEMENTS, e.target.value)); setPage(1); }}>
          {STOCK_REPORT_MOVEMENTS.map((m) => <option key={m} value={m}>{MOVEMENT_LABELS[m]}</option>)}
        </select>
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setPage(1); }} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} />
          Include draft quotations
        </label>
      </div>
      <div className="bg-card overflow-x-auto rounded-xl border">
        {report.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : report.isError ? (
          <ErrorState error={report.error} onRetry={() => report.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No products"
            description={movement === 'all' ? 'Add products to see their stock here.' : 'Nothing matches in this period. Try a longer date range.'}
            action={
              seesStocks && movement === 'all' ? (
                <Button asChild>
                  <Link href="/inventory/products">Go to Products</Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ForecastTable rows={rows} damagedHref={(r) => `/warehouse/damaged?product=${r.productId}&from=${range.from}&to=${range.to}`} label={report.data.range.label} showPeriod hrefOf={seesStocks ? (r) => `/inventory/products/${r.productId}` : undefined} />
        )}
      </div>
      {report.data && report.data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {report.data.page} of {report.data.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= report.data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </PageBody>
  );
}
