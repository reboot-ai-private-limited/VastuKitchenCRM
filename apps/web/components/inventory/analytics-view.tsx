'use client';

import { ANALYTICS_DAYS, type StockAnalyticsDto } from '@vastu/contracts';
import { AlertTriangle, XCircle, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useMasters, useStockAnalytics } from '@/lib/api/inventory';
import { formatINR, formatINRShort } from '@/lib/format';
import { formatQty } from '@/lib/stocks';
import { cn } from '@/lib/utils';
import { BarList, ChartCard, Columns, Donut, Nothing, SERIES } from './charts/charts';

const select = 'border-input bg-background h-9 rounded-md border px-2';
const count = (n: number) => String(n);
const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

export function AnalyticsView() {
  const [warehouseId, setWarehouse] = useState('');
  const [categoryId, setCategory] = useState('');
  const [days, setDays] = useState<(typeof ANALYTICS_DAYS)[number]>(90);
  const warehouses = useMasters('warehouse');
  const categories = useMasters('category');
  const q = useStockAnalytics({ warehouseId: warehouseId || undefined, categoryId: categoryId || undefined, days });

  return (
    <PageBody>
      <PageHeader title="Stock analytics" />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Warehouse" className={select} value={warehouseId} onChange={(e) => setWarehouse(e.target.value)}>
          <option value="">All warehouses</option>
          {warehouses.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select aria-label="Category" className={select} value={categoryId} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Period for movement" className={select} value={days} onChange={(e) => setDays(Number(e.target.value) as typeof days)}>
          {ANALYTICS_DAYS.map((d) => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      </div>
      {q.isPending ? (
        <div className="grid gap-3 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Figures a={q.data} />
      )}
    </PageBody>
  );
}

function Tile({ label, value, href, title }: { label: string; value: string; href: string; title?: string }) {
  return (
    <a href={href} title={title} className="bg-card hover:border-primary block rounded-xl border p-4">
      <span className="text-muted-foreground block text-xs">{label}</span>
      <span className="text-2xl font-semibold">{value}</span>
    </a>
  );
}

function Figures({ a }: { a: StockAnalyticsDto }) {
  const [all, setAll] = useState(false);
  const measure = (g: { value: number | null; items: number }) => g.value ?? g.items;
  const format = a.money ? formatINR : items;
  const groups = (list: StockAnalyticsDto['byWarehouse']) => list.map((g) => ({ key: g.id ?? 'none', label: g.name, value: measure(g) }));
  const moved = a.movement.periods.some((p) => p.in > 0 || p.out > 0);
  const health = [
    { key: 'ok', label: 'In stock', n: a.health.ok, bar: 'bg-success', Icon: CheckCircle2, text: 'text-success' },
    { key: 'low', label: 'Low', n: a.health.low, bar: 'bg-warning', Icon: AlertTriangle, text: 'text-warning' },
    { key: 'out', label: 'Out of stock', n: a.health.out, bar: 'bg-danger', Icon: XCircle, text: 'text-danger' },
  ];
  const oldest = all ? a.ageing.items : a.ageing.items.slice(0, 10);

  return (
    <>
      <div className={cn('grid grid-cols-2 gap-3', a.money ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
        {a.totals.value !== null && <Tile label="Stock value" value={formatINRShort(a.totals.value)} title={formatINR(a.totals.value)} href="#value" />}
        <Tile label="Items in stock" value={count(a.totals.inStock)} href="#value" />
        <Tile label="Low products" value={count(a.totals.low)} href="#health" />
        <Tile label="Out of stock" value={count(a.totals.out)} href="#health" />
        <Tile
          label="Not used for 90+ days"
          value={count(a.totals.old)}
          {...(a.totals.oldValue !== null ? { title: `Worth ${formatINR(a.totals.oldValue)}` } : {})}
          href="#age"
        />
      </div>
      {a.money && a.noCostItems.length > 0 && (
        <details className="bg-warning-soft rounded-md px-3 py-2">
          <summary className="cursor-pointer">{items(a.noCostItems.length)} in stock with no cost price: left out of every rupee figure.</summary>
          <ul className="mt-2 space-y-1">
            {a.noCostItems.map((i) => (
              <li key={i.variantId}><Link className="underline" href={`/inventory/products/${i.productId}`}>{i.label} ({i.code})</Link></li>
            ))}
          </ul>
        </details>
      )}

      <div id="value" className="grid scroll-mt-4 items-start gap-3 lg:grid-cols-2">
        <ChartCard title={a.money ? 'Value by warehouse' : 'Items by warehouse'} {...(a.money ? { note: 'At today’s cost price' } : {})}>
          {a.byWarehouse.length === 0 ? <Nothing>No stock here.</Nothing> : <BarList rows={groups(a.byWarehouse)} format={format} />}
        </ChartCard>
        <ChartCard title={a.money ? 'Value by category' : 'Items by category'}>
          {a.byCategory.every((c) => measure(c) === 0) ? <Nothing>No stock here.</Nothing> : <Donut rows={groups(a.byCategory)} format={format} />}
        </ChartCard>
      </div>

      <div id="health" className="scroll-mt-4">
        <ChartCard title="Stock health" note="Against each product’s minimum level, across all warehouses">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-sm" aria-hidden>
            {health.filter((h) => h.n > 0).map((h) => <div key={h.key} className={h.bar} style={{ flexGrow: h.n }} />)}
          </div>
          <ul className="flex flex-wrap gap-4">
            {health.map((h) => (
              <li key={h.key} className="flex items-center gap-1.5">
                <h.Icon className={cn('size-4', h.text)} aria-hidden />
                {h.label}: <span className="tabular font-semibold">{h.n}</span>
              </li>
            ))}
          </ul>
          {a.health.toOrder.length > 0 && (
            <ul className="max-h-64 divide-y overflow-y-auto border-t">
              {a.health.toOrder.map((p) => (
                <li key={p.productId} className="flex items-center gap-3 py-1.5">
                  <Link href={`/inventory/products/${p.productId}`} className="min-w-0 flex-1 truncate hover:underline">{p.name}</Link>
                  <span className="tabular text-muted-foreground">{formatQty(p.onHand)} of min {formatQty(p.minLevel)} {p.unit}</span>
                  <span className={cn('w-10 text-right text-xs font-semibold', p.level === 'OUT' ? 'text-danger' : 'text-warning')}>{p.level === 'OUT' ? 'Out' : 'Low'}</span>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <ChartCard title={`Stock in and out, by ${a.movement.by}`} note={a.money ? 'Rupees at today’s cost price' : 'Number of movements'}>
          {moved ? (
            <Columns
              labels={a.movement.periods.map((p) => p.label)}
              series={[
                { name: 'In', color: SERIES[0], values: a.movement.periods.map((p) => p.in) },
                { name: 'Out', color: SERIES[1], values: a.movement.periods.map((p) => p.out) },
              ]}
              format={a.money ? formatINRShort : count}
            />
          ) : (
            <Nothing>Nothing moved in this period.</Nothing>
          )}
        </ChartCard>
        <ChartCard title="Top moving items" note="Times delivered or removed in this period">
          {a.topMoving.length === 0 ? (
            <Nothing>Nothing went out in this period.</Nothing>
          ) : (
            <BarList rows={a.topMoving.map((t) => ({ key: t.variantId, label: t.label, value: t.times }))} format={(n) => `${n}×`} />
          )}
        </ChartCard>
      </div>

      <div id="age" className="scroll-mt-4">
        <ChartCard title="Age since last used" note="Days since delivered or removed; if never, since it first came in">
          {a.ageing.items.length === 0 ? (
            <Nothing>No stock here.</Nothing>
          ) : (
            <>
              <Columns
                labels={a.ageing.buckets.map((b) => `${b.key} days`)}
                series={[{ name: 'Items', color: 'var(--primary)', values: a.ageing.buckets.map((b) => b.items) }]}
                format={count}
              />
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="text-muted-foreground text-xs">
                    <tr>
                      <th className="py-1 text-left font-medium">Item</th>
                      <th className="px-2 text-right font-medium">On hand</th>
                      <th className="px-2 text-right font-medium">Days</th>
                      {a.money && <th className="text-right font-medium">Value</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {oldest.map((i) => (
                      <tr key={i.variantId} className="border-t">
                        <td className="py-1.5"><Link href={`/inventory/products/${i.productId}`} className="hover:underline">{i.label}</Link></td>
                        <td className="tabular px-2 text-right whitespace-nowrap">{formatQty(i.onHand)} {i.unit}</td>
                        <td className="tabular px-2 text-right whitespace-nowrap">{i.days}{i.neverUsed && <span className="text-muted-foreground text-xs"> never used</span>}</td>
                        {a.money && <td className="tabular text-right">{i.value === null ? '—' : formatINR(i.value)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {a.ageing.items.length > 10 && (
                <button type="button" className="text-primary text-xs font-medium" onClick={() => setAll(!all)}>
                  {all ? 'Show the 10 oldest' : `Show all ${a.ageing.items.length}`}
                </button>
              )}
            </>
          )}
        </ChartCard>
      </div>
    </>
  );
}
