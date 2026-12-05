'use client';

import { Download, Search } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { downloadText } from '@/lib/download';
import {
  applyFilters,
  isFiltered,
  NO_FILTERS,
  optionsOf,
  reportCsv,
  totalsRow,
  type Column,
  type Filters,
  type Row,
} from '@/lib/hr-report-grid';
import { cn } from '@/lib/utils';

const ALL = '__all__';

/**
 * The prototype's report screen as a spreadsheet: a filter bar, "Clear filter", "Export CSV" of
 * what is on screen, and a dense grid with a frozen header and first column, row numbers and a
 * totals row. `filterBy` columns become dropdowns.
 */
export function ReportGrid({
  rows,
  columns,
  filterBy = [],
  file,
  loading,
  toolbar,
  empty = 'Nothing to show.',
  rowHref,
}: {
  rows: Row[];
  columns: Column[];
  filterBy?: Array<{ key: string; label: string }>;
  file: string;
  loading?: boolean;
  /** Extra controls on the left of the bar (a month stepper, a report type). */
  toolbar?: ReactNode;
  empty?: string;
  /** Makes the first cell of each row a link. */
  rowHref?: (row: Row) => string;
}) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const shown = useMemo(() => applyFilters(rows, columns, filters), [rows, columns, filters]);
  const total = useMemo(() => totalsRow(shown, columns), [shown, columns]);
  const show = (c: Column, r: Row) => (c.format ? c.format(r[c.key] ?? null) : String(r[c.key] ?? ''));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {toolbar}
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            aria-label="Search the report"
            placeholder="Search"
            className="pl-8"
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          />
        </div>
        {filterBy.map((f) => (
          <Select
            key={f.key}
            value={filters.equals[f.key] || ALL}
            onValueChange={(v) => setFilters((x) => ({ ...x, equals: { ...x.equals, [f.key]: v === ALL ? '' : v } }))}
          >
            <SelectTrigger aria-label={f.label} className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All {f.label.toLowerCase()}</SelectItem>
              {optionsOf(rows, f.key).map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
        {isFiltered(filters) && (
          <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
            Clear filter
          </Button>
        )}
        <Button variant="outline" className="ml-auto" disabled={loading || shown.length === 0} onClick={() => downloadText(file, reportCsv(shown, columns))}>
          <Download /> Export CSV
        </Button>
      </div>

      <div className="bg-card max-h-[70vh] overflow-auto rounded-[10px] border">
        <table className="data-table w-full border-collapse text-[0.8125rem] whitespace-nowrap">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#f3f6f4] text-xs">
              <th className="text-muted-foreground w-10 border-r border-b px-2 py-2 text-right font-medium">#</th>
              {columns.map((c, i) => (
                <th
                  key={c.key}
                  className={cn(
                    'text-muted-foreground border-r border-b px-3 py-2 font-medium last:border-r-0',
                    c.align === 'right' ? 'text-right' : 'text-left',
                    i === 0 && 'sticky left-10 z-20 bg-[#f3f6f4]',
                  )}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columns.length + 1} className="text-muted-foreground px-3 py-8 text-center">
                  Loading…
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="text-muted-foreground px-3 py-8 text-center">
                  {rows.length === 0 ? empty : 'No rows match the filter.'}
                </td>
              </tr>
            ) : (
              shown.map((r, n) => (
                <tr key={n} className="hover:bg-[#f4faf7]">
                  <td className="text-muted-foreground border-r border-b px-2 py-1.5 text-right text-xs">{n + 1}</td>
                  {columns.map((c, i) => (
                    <td
                      key={c.key}
                      className={cn(
                        'border-r border-b px-3 py-1.5 last:border-r-0',
                        c.align === 'right' && 'tabular text-right',
                        i === 0 && 'bg-card sticky left-10 font-medium',
                      )}
                    >
                      {i === 0 && rowHref ? (
                        <Link href={rowHref(r)} className="text-primary hover:underline">
                          {show(c, r)}
                        </Link>
                      ) : (
                        show(c, r)
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {total && shown.length > 0 && (
            <tfoot className="sticky bottom-0">
              <tr className="bg-[#f3f6f4] font-semibold">
                <td className="border-r border-t px-2 py-2" />
                {columns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn('border-r border-t px-3 py-2 last:border-r-0', c.align === 'right' && 'tabular text-right', i === 0 && 'sticky left-10 bg-[#f3f6f4]')}
                  >
                    {c.sum ? show(c, total) : String(total[c.key] ?? '')}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-muted-foreground text-xs">
        {shown.length} {shown.length === 1 ? 'row' : 'rows'}
        {shown.length !== rows.length && ` of ${rows.length}`}
      </p>
    </div>
  );
}
