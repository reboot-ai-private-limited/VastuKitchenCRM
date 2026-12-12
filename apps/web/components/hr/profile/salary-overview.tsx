'use client';

import { ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useEmployeeSalary, useRemoveSalaryRevision } from '@/lib/api/hr-salary';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { rupeesOf } from '@/lib/hr-salary';
import { BreakdownTable } from '../salary/breakdown-table';

/** The salary tab's first screen: CTC up front, the three numbers people ask about, the rest folded away. */
export function SalaryOverview({ userId, canEdit, onEdit }: { userId: string; canEdit: boolean; onEdit: () => void }) {
  const q = useEmployeeSalary(userId);
  const remove = useRemoveSalaryRevision(userId);
  const [open, setOpen] = useState(false);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const cur = q.data.current;
  const today = businessDate();
  if (!cur)
    return (
      <div className="rounded-lg border border-dashed p-4 text-sm">
        <p className="font-medium">No salary set yet</p>
        <p className="text-muted-foreground">Until a CTC is set, the salary sheet uses their fixed monthly salary.</p>
        {canEdit && (
          <Button size="sm" className="mt-2" onClick={onEdit}>
            <Pencil /> Set CTC
          </Button>
        )}
      </div>
    );
  const m = cur.breakdown.monthly;
  const upcoming = q.data.revisions.filter((r) => r.effectiveFrom > today);
  return (
    <div className="space-y-4">
      <div className="rounded-xl border p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-muted-foreground text-xs">CTC</p>
          {canEdit && (
            <Button variant="outline" size="sm" onClick={onEdit}>
              <Pencil /> Edit salary
            </Button>
          )}
        </div>
        <p className="tabular text-3xl font-semibold">
          {formatINR(cur.ctcAnnual)}
          <span className="text-muted-foreground text-sm font-normal"> a year · {formatINR(Math.round(cur.ctcAnnual / 12))} a month</span>
        </p>
        <p className="text-muted-foreground mt-1 text-xs">
          {cur.templateName} · since {formatDay(cur.effectiveFrom)}
          {Object.keys(cur.overrides).length > 0 ? ` · ${Object.keys(cur.overrides).length} personal rule${Object.keys(cur.overrides).length === 1 ? '' : 's'}` : ''}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
          <Stat label="Gross a month" value={rupeesOf(m.gross)} />
          <Stat label="Deductions" value={`− ${rupeesOf(m.deductions)}`} />
          <Stat label="Take-home" value={rupeesOf(m.net)} strong />
        </div>
      </div>
      {upcoming.length > 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Upcoming change: {formatINR(upcoming[0]!.ctcAnnual)} a year from {formatDay(upcoming[0]!.effectiveFrom)} <Badge variant="outline">Upcoming</Badge>
        </p>
      )}
      <div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-primary flex items-center gap-1 text-sm font-medium">
          <ChevronDown className={`size-4 transition-transform ${open ? '' : '-rotate-90'}`} /> {open ? 'Hide' : 'Show'} how it is worked out
        </button>
        {open && <div className="mt-2"><BreakdownTable breakdown={cur.breakdown} /></div>}
      </div>
      {q.data.revisions.length > 1 && (
        <div>
          <h3 className="mb-1.5 text-sm font-semibold">Salary history</h3>
          <ol className="divide-y rounded-lg border text-sm">
            {q.data.revisions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 px-3 py-2">
                <span className="tabular w-28 shrink-0 font-medium">{formatDay(r.effectiveFrom)}</span>
                <span>{formatINR(r.ctcAnnual)} a year</span>
                <span className="text-muted-foreground text-xs">take-home {rupeesOf(r.breakdown.monthly.net)} · {r.templateName}{r.note ? ` · ${r.note}` : ''}</span>
                <span className="ml-auto flex items-center gap-1">
                  {r.id === cur.id && <Badge>In force</Badge>}
                  {r.effectiveFrom > today && <Badge variant="outline">Upcoming</Badge>}
                  {canEdit && (
                    <ConfirmButton
                      title={`Remove the salary from ${formatDay(r.effectiveFrom)}?`}
                      description="The salary before it carries on in its place."
                      onConfirm={() => remove.mutate(r.id, { onSuccess: () => toast.success('Salary change removed'), onError: () => toast.error('Could not remove it.') })}
                    >
                      <Button variant="ghost" size="icon" aria-label={`Remove the salary from ${formatDay(r.effectiveFrom)}`}>
                        <Trash2 />
                      </Button>
                    </ConfirmButton>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className={`tabular ${strong ? 'text-lg font-semibold' : 'text-base font-medium'}`}>{value}</p>
    </div>
  );
}
