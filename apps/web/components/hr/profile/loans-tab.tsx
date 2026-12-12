'use client';

import type { LoanDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLoans } from '@/lib/api/hr-loans';
import { formatINR, formatDay } from '@/lib/format';
import { monthLabel } from '@/lib/hr';
import { LoanCard, NewLoan } from '../payroll/loans';
import { Pager } from './pager';

interface Item {
  sort: string;
  title: string;
  detail: string;
  tone: 'give' | 'take' | 'info';
}

/** Loans and advances as one timeline: given, taken from each payroll, paused, closed. */
function timeline(loans: LoanDto[]): Item[] {
  const out: Item[] = [];
  for (const l of loans) {
    const what = l.kind === 'ADVANCE' ? 'Advance' : 'Loan';
    out.push({ sort: `${l.issuedOn}~0`, title: `${what} of ${formatINR(l.amount)} given`, detail: [formatDay(l.issuedOn), l.monthlyRecovery === null ? 'taken as much as the pay allows each month' : `${formatINR(l.monthlyRecovery)} a month`, l.createdByName ? `by ${l.createdByName}` : '', l.note ?? ''].filter(Boolean).join(' · '), tone: 'give' });
    let left = l.amount;
    for (const r of l.recoveries) {
      left = Math.round((left - r.amount) * 100) / 100;
      out.push({ sort: `${r.month}-28~1`, title: `${formatINR(r.amount)} taken in ${monthLabel(r.month)} payroll`, detail: `${what} · ${left > 0 ? `${formatINR(left)} still owed` : 'fully paid back'}`, tone: 'take' });
    }
    for (const m of l.skipMonths) out.push({ sort: `${m}-15~1`, title: `${monthLabel(m)} skipped`, detail: `${what} paused for that month`, tone: 'info' });
    if (l.status === 'CLOSED') out.push({ sort: `9999~2${l.id}`, title: `${what} closed early`, detail: l.closedNote ?? '', tone: 'info' });
  }
  return out.sort((a, b) => b.sort.localeCompare(a.sort));
}

export function LoansTab({ userId, name, canEdit }: { userId: string; name: string; canEdit: boolean }) {
  const q = useLoans({ userId });
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const owed = q.data.filter((l) => l.status === 'ACTIVE').reduce((s, l) => s + l.outstanding, 0);
  const given = q.data.reduce((s, l) => s + l.amount, 0);
  const items = timeline(q.data);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="bg-muted/40 rounded-lg border px-3 py-2">
          <p className="text-muted-foreground text-xs">{name} owes</p>
          <p className="tabular text-xl font-semibold">{formatINR(owed)}</p>
        </div>
        <div className="bg-muted/40 rounded-lg border px-3 py-2">
          <p className="text-muted-foreground text-xs">Given in total</p>
          <p className="tabular text-xl font-semibold">{formatINR(given)}</p>
        </div>
        <span className="flex-1" />
        {canEdit && !adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus /> Give a loan or advance
          </Button>
        )}
      </div>
      {adding && <NewLoan userId={userId} onDone={() => setAdding(false)} />}
      {canEdit && q.data.some((l) => l.status === 'ACTIVE' && l.outstanding > 0) && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Running now</h3>
          {q.data.filter((l) => l.status === 'ACTIVE' && l.outstanding > 0).map((l) => (
            <LoanCard key={l.id} loan={l} canEdit={canEdit} />
          ))}
        </section>
      )}
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No loans or advances yet.</p>
      ) : (
        <>
          <ol className="relative space-y-4 border-l pl-5">
            {items.slice((page - 1) * 12, page * 12).map((it, i) => (
              <li key={`${it.sort}-${i}`} className="relative">
                <span className={`absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full ${it.tone === 'give' ? 'bg-primary' : it.tone === 'take' ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />
                <p className="text-sm font-medium">{it.title}</p>
                <p className="text-muted-foreground text-xs">{it.detail}</p>
              </li>
            ))}
          </ol>
          <Pager page={page} total={items.length} onPage={setPage} />
        </>
      )}
    </div>
  );
}
