'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePersonPayslips } from '@/lib/api/hr-payroll';
import { monthLabel } from '@/lib/hr';
import { rupeesOf } from '@/lib/hr-salary';
import { Pager } from './pager';

/** Every finalized payslip of one person, newest first, a page at a time. */
export function PayslipsTab({ userId }: { userId: string }) {
  const q = usePersonPayslips(userId);
  const [year, setYear] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const all = q.data;
  if (all.length === 0) return <p className="text-muted-foreground text-sm">No payslips yet. They appear here once a month&apos;s payroll is finalized.</p>;
  const years = [...new Set(all.map((p) => p.month.slice(0, 4)))];
  const rows = year === 'ALL' ? all : all.filter((p) => p.month.startsWith(year));
  const shown = rows.slice((page - 1) * 12, page * 12);
  const paid = rows.filter((p) => p.status === 'PAID');
  const sum = (xs: typeof rows) => xs.reduce((s, p) => s + p.net, 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={year === 'ALL' ? 'Net paid so far' : `Net paid in ${year}`} value={rupeesOf(sum(paid))} />
        <Stat label="Average net pay" value={rows.length ? rupeesOf(Math.round(sum(rows) / rows.length)) : '—'} />
        <Stat label="Finalized, not paid yet" value={String(rows.filter((p) => p.status !== 'PAID').length)} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {['ALL', ...years].map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => (setYear(y), setPage(1))}
            className={`rounded-md border px-2.5 py-1 text-xs ${y === year ? 'bg-accent text-accent-foreground font-medium' : 'text-muted-foreground bg-card'}`}
          >
            {y === 'ALL' ? 'All years' : y}
          </button>
        ))}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Month</TableHead>
            <TableHead className="text-right">Gross</TableHead>
            <TableHead className="text-right">Deductions</TableHead>
            <TableHead className="text-right">Net pay</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-px" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="font-medium">{monthLabel(p.month)}</TableCell>
              <TableCell className="tabular text-right">{rupeesOf(p.gross)}</TableCell>
              <TableCell className="tabular text-right">{rupeesOf(p.gross - p.net)}</TableCell>
              <TableCell className="tabular text-right font-semibold">{rupeesOf(p.net)}</TableCell>
              <TableCell>{p.status === 'PAID' ? <Badge>Paid</Badge> : <Badge variant="secondary">Finalized</Badge>}</TableCell>
              <TableCell>
                <Link href={`/hr/payslips/${p.id}`} className="text-primary text-sm">
                  View
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager page={page} total={rows.length} onPage={setPage} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-muted/40 rounded-lg border px-3 py-2">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="tabular text-lg font-semibold">{value}</p>
    </div>
  );
}
