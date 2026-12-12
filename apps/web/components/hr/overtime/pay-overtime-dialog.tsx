'use client';

import type { OvertimeSheetDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useDecideOvertime } from '@/lib/api/hr-payroll';
import { hm, rupeesOf } from '@/lib/hr-salary';
import { viewOf } from './overtime-state';

/** Hours as typed ("2.5", "2:30") to minutes; null when it is not a number. */
const toMinutes = (t: string): number | null => {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(t.trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(t);
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 60) : null;
};
const text = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

/** Pay part of one person's overtime (and part of their earlier dues) with the month's payroll. */
export function PayOvertimeDialog({ row, month, onClose }: { row: OvertimeSheetDto['rows'][number]; month: string; onClose: () => void }) {
  const decide = useDecideOvertime(row.userId);
  const v = viewOf(row);
  const total = row.totalMinutes;
  const dues = row.payout?.previousDueMinutes ?? 0;
  const [pay, setPay] = useState(text(total - Math.min(total, row.payout?.decision?.carryMinutes ?? 0)));
  const [dueText, setDueText] = useState(text(Math.min(dues, row.payout?.decision?.payDueMinutes ?? 0)));
  const [error, setError] = useState<string | null>(null);
  const payMin = toMinutes(pay);
  const dueMin = toMinutes(dueText);
  const problem = payMin === null || dueMin === null ? 'Hours as 1:30 or 1.5' : payMin > total ? `At most ${hm(total)}` : dueMin > dues ? `At most ${hm(dues)} of dues` : null;
  const rate = row.ratePerHour ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && !decide.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pay overtime in payroll</DialogTitle>
          <DialogDescription>
            {row.name} · {total > 0 ? `${hm(total)} earned` : 'nothing earned'} · ₹{rate} an hour
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="po-pay">Pay this month (hours)</Label>
            <div className="flex items-center gap-2">
              <Input id="po-pay" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} className="max-w-32" />
              <Button type="button" variant="outline" size="sm" onClick={() => setPay(text(total))}>All {hm(total)}</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setPay('0:00')}>None</Button>
            </div>
            <p className="text-muted-foreground text-xs">
              {payMin !== null && payMin <= total ? `${rupeesOf(Math.round((payMin / 60) * rate * 100))} now; ${hm(total - payMin)} stays due.` : ' '}
            </p>
          </div>
          {dues > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="po-due">Also pay earlier dues (hours, up to {hm(dues)})</Label>
              <Input id="po-due" inputMode="decimal" value={dueText} onChange={(e) => setDueText(e.target.value)} className="max-w-32" />
            </div>
          )}
          {error && <p role="alert" className="text-danger text-sm">{error}</p>}
          {v.locked && <p className="text-sm">This month is finalized.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={decide.isPending}>Cancel</Button>
          <Button
            disabled={!!problem || decide.isPending || v.locked}
            title={problem ?? undefined}
            onClick={() =>
              decide.mutate(
                { month, carryMinutes: total - (payMin ?? 0), payDueMinutes: dueMin ?? 0 },
                {
                  onSuccess: (x) => {
                    if (!x.saved) return setError(x.reason ?? 'Not saved');
                    toast.success('Overtime saved');
                    onClose();
                  },
                  onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong.'),
                },
              )
            }
          >
            {decide.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
