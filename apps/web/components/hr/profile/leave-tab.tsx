'use client';

import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePersonLeave } from '@/lib/api/hr-leave';
import { formatDay } from '@/lib/format';
import { Pager } from './pager';

const KIND: Record<string, string> = {
  ACCRUAL: 'Earned',
  USE: 'Taken',
  CANCEL_USE: 'Leave cancelled',
  CARRY_LAPSE: 'Lapsed at year end',
  ENCASH: 'Paid out',
  ADJUST: 'Adjusted by HR',
};
const days = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 100) / 100}`;

/** Leave balances for the current year, then every entry (earned, taken, adjusted) newest first. */
export function LeaveTab({ userId }: { userId: string }) {
  const q = usePersonLeave(userId);
  const [type, setType] = useState('ALL');
  const [page, setPage] = useState(1);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const names = new Map(d.balances.map((b) => [b.typeCode, b.name]));
  const entries = type === 'ALL' ? d.entries : d.entries.filter((e) => e.typeCode === type);
  const shown = entries.slice((page - 1) * 12, page * 12);
  return (
    <div className="space-y-4">
      {!d.joiningDate && <p className="text-warning text-sm">No joining date is set in the HR profile, so nothing is earned yet.</p>}
      {d.onProbationUntil && <p className="text-muted-foreground text-sm">On probation until {formatDay(d.onProbationUntil)}.</p>}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Balances · {d.leaveYear.label}</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {d.balances
            .filter((b) => b.tracked)
            .map((b) => (
              <div key={b.typeCode} className="bg-muted/40 rounded-lg border px-3 py-2.5">
                <p className="text-sm font-medium">{b.name}</p>
                <p className="tabular text-2xl font-semibold">{Math.round(b.balance * 100) / 100}<span className="text-muted-foreground ml-1 text-xs font-normal">days left</span></p>
                <p className="text-muted-foreground text-xs">
                  {b.usedThisYear} taken this year{b.pending > 0 ? ` · ${b.pending} waiting for a decision` : ''}
                </p>
              </div>
            ))}
        </div>
      </div>
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">History</h3>
          <select
            aria-label="Leave type"
            className="bg-card h-8 rounded-md border px-2 text-xs"
            value={type}
            onChange={(e) => (setType(e.target.value), setPage(1))}
          >
            <option value="ALL">All types</option>
            {d.balances.map((b) => (
              <option key={b.typeCode} value={b.typeCode}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        {entries.length === 0 ? (
          <p className="text-muted-foreground text-sm">No leave entries yet.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead className="text-right">Days</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((e, i) => (
                  <TableRow key={`${e.date}-${e.typeCode}-${i}`}>
                    <TableCell className="tabular whitespace-nowrap">{formatDay(e.date)}</TableCell>
                    <TableCell>{names.get(e.typeCode) ?? e.typeCode}</TableCell>
                    <TableCell>{KIND[e.kind] ?? e.kind}</TableCell>
                    <TableCell className={`tabular text-right ${e.days < 0 ? 'text-destructive' : ''}`}>{days(e.days)}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {e.note}
                      {e.byName ? ` · by ${e.byName}` : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pager page={page} total={entries.length} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
