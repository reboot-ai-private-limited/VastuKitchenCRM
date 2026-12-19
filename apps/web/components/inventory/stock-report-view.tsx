'use client';

import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DateRangePicker, describeRange, type DayRange } from '@/components/ui/date-range-picker';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebounced } from '@/hooks/use-debounced';
import { useStockReport } from '@/lib/api/inventory';
import { ForecastTable } from './forecast-table';

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** The stock report: what is here now, what is promised, what is coming, and what moved in the period. */
export function StockReportView() {
  const [range, setRange] = useState<DayRange>(() => ({ from: today(), to: today() }));
  const [drafts, setDrafts] = useState(false);
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const report = useStockReport({ from: range.from, to: range.to, includeDrafts: drafts, search, page });
  const rows = report.data?.items ?? [];

  return (
    <PageBody>
      <PageHeader
        title="Stock"
        description="What is on hand, what is promised, what is coming, and what moved. Forecast = on hand + incoming − outgoing."
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search products" placeholder="Search name or code" className="max-w-xs" value={typed} onChange={(e) => { setTyped(e.target.value); setPage(1); }} />
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setPage(1); }} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} />
          Include draft quotations
        </label>
      </div>
      {report.data && <p className="text-muted-foreground text-sm">Opening, In, Out and Closing are for {describeRange(range)}. On hand, Free, Incoming, Outgoing and Forecast are as of now.</p>}
      <div className="bg-card overflow-x-auto rounded-xl border">
        {report.isPending ? (
          <div className="space-y-2 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
        ) : report.isError ? (
          <ErrorState error={report.error} onRetry={() => report.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No products"
            description="Add products to see their stock here."
            action={
              <Button asChild>
                <Link href="/inventory/products">Go to Products</Link>
              </Button>
            }
          />
        ) : (
          <ForecastTable rows={rows} label={report.data.range.label} showPeriod />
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
