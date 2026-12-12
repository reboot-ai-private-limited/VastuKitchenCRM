'use client';

import type { OvertimeSheetDto } from '@vastu/contracts';
import { Clock, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useOvertimeSheet } from '@/lib/api/hr-attendance';
import { useDecideOvertime, useDecideOvertimeMany } from '@/lib/api/hr-payroll';
import { currentMonth, monthLabel } from '@/lib/hr';
import { hm, rupeesOf } from '@/lib/hr-salary';
import { MonthStepper } from '../month-stepper';
import { PayOvertimeDialog } from './pay-overtime-dialog';
import { viewOf } from './overtime-state';

type Row = OvertimeSheetDto['rows'][number];

const ALL = 24 * 60 * 31;
const hours = (minutes: number) => (minutes > 0 ? hm(minutes) : '—');
const money = (paise: number) => (paise > 0 ? rupeesOf(paise) : '—');
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * Overtime for the month. HR decides what goes to payroll: switch a person on to pay all of it,
 * off to hold it back as due, or pay part. Paid overtime reaches that month's payslip.
 */
export function OvertimeView() {
  const [month, setMonth] = useState(currentMonth());
  const q = useOvertimeSheet(month);
  const many = useDecideOvertimeMany();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<Row | null>(null);
  const rows = q.data?.rows ?? [];
  const views = new Map(rows.map((r) => [r.userId, viewOf(r)]));
  const sum = (pick: (v: ReturnType<typeof viewOf>) => number) => rows.reduce((n, r) => n + pick(views.get(r.userId)!), 0);
  const earned = rows.reduce((n, r) => n + r.totalMinutes, 0);
  const locked = rows.some((r) => r.payout?.status === 'FINALIZED');

  const bulk = (action: 'PAY_ALL' | 'HOLD_ALL' | 'PAY_DUES') =>
    many.mutate(
      { month, userIds: [...picked], action },
      {
        onSuccess: (r) => {
          toast.success(`${r.saved} saved${r.skipped.length ? `, ${r.skipped.length} skipped: ${r.skipped.map((s) => s.name).join(', ')}` : ''}`);
          setPicked(new Set());
        },
        onError: (e) => toast.error(message(e)),
      },
    );

  return (
    <PageBody>
      <PageHeader title="Overtime" description="Extra hours from attendance. Choose what goes to payroll; the rest stays due." />
      <div className="flex flex-wrap items-center gap-2">
        <MonthStepper month={month} onChange={(m) => { setMonth(m); setPicked(new Set()); }} />
        <Link className="text-primary ml-auto text-sm underline" href="/hr/masters?section=overtime">
          Overtime policy
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Overtime hours" value={hm(earned)} loading={q.isPending} />
        <StatCard label="Goes to payroll" value={`${hm(sum((v) => v.paidMin))} · ${rupeesOf(sum((v) => v.paidAmt))}`} loading={q.isPending} />
        <StatCard label="Due (not paid yet)" value={`${hm(sum((v) => v.dueMin + v.before))} · ${rupeesOf(sum((v) => v.dueAmt + v.beforeAmt))}`} loading={q.isPending} />
        <StatCard label="People" value={rows.length} loading={q.isPending} />
      </div>

      {picked.size > 0 && (
        <div className="bg-card shadow-card flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm" role="region" aria-label="Selected people">
          <span className="font-medium">{picked.size} selected</span>
          <Button size="sm" disabled={many.isPending || locked} onClick={() => bulk('PAY_ALL')}>{many.isPending ? 'Saving…' : 'Pay all overtime'}</Button>
          <Button size="sm" variant="outline" disabled={many.isPending || locked} onClick={() => bulk('HOLD_ALL')}>Hold all back</Button>
          <Button size="sm" variant="outline" disabled={many.isPending || locked} onClick={() => bulk('PAY_DUES')}>Pay their dues</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
          {locked && <span className="text-muted-foreground text-xs">Some of this month is finalized; reopen its payroll to change it.</span>}
        </div>
      )}

      <div className="bg-card shadow-card relative overflow-hidden rounded-xl border">
        {q.isFetching && !q.isPending && <div className="bg-primary/70 absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse" role="progressbar" aria-label="Loading" />}
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Clock} title="No overtime" description={`Nobody worked extra in ${monthLabel(month)}, and nothing is due from before.`} />
        ) : (
          <Table className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Select everyone"
                    checked={picked.size === rows.length}
                    onCheckedChange={(c) => setPicked(c ? new Set(rows.map((r) => r.userId)) : new Set())}
                  />
                </TableHead>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Overtime</TableHead>
                <TableHead>In payroll</TableHead>
                <TableHead className="text-right">Paid hrs</TableHead>
                <TableHead className="text-right">Paid ₹</TableHead>
                <TableHead className="text-right">Due hrs</TableHead>
                <TableHead className="text-right">Due ₹</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Due from earlier</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <OvertimeRow
                  key={`${r.userId}-${month}`}
                  r={r}
                  month={month}
                  v={views.get(r.userId)!}
                  selected={picked.has(r.userId)}
                  onSelect={(c) => setPicked((s) => { const n = new Set(s); if (c) n.add(r.userId); else n.delete(r.userId); return n; })}
                  onPart={() => setPaying(r)}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Paid overtime is added to that month&apos;s payslip. HR can also change it in Payroll while the month is a draft. Who
        gets overtime at all is set in the company rule and on each person&apos;s profile.
      </p>
      {paying && <PayOvertimeDialog row={paying} month={month} onClose={() => setPaying(null)} />}
    </PageBody>
  );
}

function OvertimeRow({ r, month, v, selected, onSelect, onPart }: { r: Row; month: string; v: ReturnType<typeof viewOf>; selected: boolean; onSelect: (c: boolean) => void; onPart: () => void }) {
  const decide = useDecideOvertime(r.userId);
  const on = v.state === 'PAID' || v.state === 'PART';
  const toggle = (next: boolean) =>
    decide.mutate(
      { month, carryMinutes: next ? 0 : ALL, payDueMinutes: r.payout?.decision?.payDueMinutes ?? 0 },
      { onError: (e) => toast.error(message(e)), onSuccess: (x) => !x.saved && toast.error(x.reason ?? 'Not saved') },
    );
  return (
    <TableRow>
      <TableCell>
        <Checkbox aria-label={`Select ${r.name}`} checked={selected} onCheckedChange={(c) => onSelect(c === true)} />
      </TableCell>
      <TableCell>
        <Link href={`/hr/overtime/${r.userId}?month=${month}`} className="font-semibold hover:underline">
          {r.name}
        </Link>
        <span className="text-muted-foreground block text-xs">{r.designation ?? '—'}</span>
      </TableCell>
      <TableCell className="tabular text-right font-medium">{hours(r.totalMinutes)}</TableCell>
      <TableCell>
        {v.state === 'NOT_ALLOWED' ? (
          <span className="text-muted-foreground text-xs">
            Not paid by their setting.{' '}
            <Link className="text-primary underline" href={`/hr/employees/${r.userId}`}>Customize</Link>
          </span>
        ) : v.state === 'NONE' ? (
          <span className="text-muted-foreground text-xs">Dues only</span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <Switch size="sm" aria-label={`Pay ${r.name}'s overtime in payroll`} checked={on} disabled={decide.isPending || v.locked} onCheckedChange={toggle} />
            {decide.isPending && <Loader2 className="text-muted-foreground size-3.5 animate-spin" aria-label="Saving" />}
            {v.state === 'PAID' && <Badge variant={v.locked ? 'default' : 'outline'}>{v.locked ? 'OT paid' : v.draft ? 'In draft' : 'Will be paid'}</Badge>}
            {v.state === 'PART' && <Badge variant="outline">Part paid</Badge>}
            {v.state === 'HELD' && <Badge variant="outline">Held back</Badge>}
            {!v.locked && <Button variant="ghost" size="xs" onClick={onPart}>Pay part…</Button>}
          </span>
        )}
      </TableCell>
      <TableCell className="tabular text-right">{hours(v.paidMin)}</TableCell>
      <TableCell className="tabular text-right">{money(v.paidAmt)}</TableCell>
      <TableCell className="tabular text-right">{hours(v.dueMin + v.before)}</TableCell>
      <TableCell className="tabular text-right">{money(v.dueAmt + v.beforeAmt)}</TableCell>
      <TableCell className="tabular text-muted-foreground hidden text-right lg:table-cell">
        {v.before > 0 ? `${hm(v.before)} · ${rupeesOf(v.beforeAmt)}` : '—'}
      </TableCell>
    </TableRow>
  );
}
