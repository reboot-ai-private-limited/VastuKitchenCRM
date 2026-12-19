'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useInventoryOptions, useStockReport } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { ForecastTable } from './forecast-table';

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** On the product page: what is coming and going, the forecast, and what to order. */
export function ForecastPanel({ productId }: { productId: string }) {
  const [drafts, setDrafts] = useState(false);
  const options = useInventoryOptions();
  const report = useStockReport({ from: today(), to: today(), includeDrafts: drafts, search: '', page: 1, productId });
  if (report.isPending) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => report.refetch()} />;
  const rows = report.data.items;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} />
        Include draft quotations (what-if)
      </label>
      <div className="bg-card overflow-x-auto rounded-xl border">
        <ForecastTable
          rows={rows}
          label="today"
          showPeriod={false}
          renderAction={(r) =>
            r.suggestedOrder > 0 && options.data?.allowStandalonePurchase !== false ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/inventory/purchase/new?code=${encodeURIComponent(r.code)}&qty=${r.suggestedOrder}`}>
                  Order {formatQty(r.suggestedOrder)}
                </Link>
              </Button>
            ) : null
          }
        />
      </div>
      <p className="text-muted-foreground text-sm">
        Forecast = on hand + incoming − outgoing. “Order” suggests enough to cover promised sales and the minimum level, and opens a purchase quotation to fill in.
      </p>
    </div>
  );
}
