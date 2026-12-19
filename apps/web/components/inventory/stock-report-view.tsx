'use client';

import { REPORT_PERIODS, REPORT_PERIOD_LABEL, type ReportPeriod } from '@vastu/contracts';
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebounced } from '@/hooks/use-debounced';
import { useStockReport } from '@/lib/api/inventory';
import { ForecastTable } from './forecast-table';

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** The stock report: what is here now, what is promised, what is coming, and what moved in the period. */
export function StockReportView() {
  const [period, setPeriod] = useState<ReportPeriod>('day');
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [drafts, setDrafts] = useState(false);
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(typed.trim(), 250);
  const report = useStockReport({ period, date, from, to, includeDrafts: drafts, search, page });
  const rows = report.data?.items ?? [];

  return (
    <PageBody>
      <PageHeader
        title="Stock"
        description="What is on hand, what is promised, what is coming, and what moved. Forecast = on hand + incoming − outgoing."
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search products" placeholder="Search name or code" className="max-w-xs" value={typed} onChange={(e) => { setTyped(e.target.value); setPage(1); }} />
        <div className="flex gap-1" role="group" aria-label="Period">
          {REPORT_PERIODS.map((p) => (
            <Button key={p} size="sm" variant={period === p ? 'default' : 'outline'} aria-pressed={period === p} onClick={() => { setPeriod(p); setPage(1); }}>
              {REPORT_PERIOD_LABEL[p]}
            </Button>
          ))}
        </div>
        {period === 'custom' ? (
          <>
            <Input aria-label="From" type="date" className="w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            <Input aria-label="To" type="date" className="w-40" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </>
        ) : (
          <Input aria-label="Any day in the period" type="date" className="w-40" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} />
          Include draft quotations
        </label>
      </div>
      {report.data && <p className="text-muted-foreground text-sm">Moves shown for {report.data.range.label}. On hand, incoming, outgoing and forecast are as of now.</p>}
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
