'use client';

import { Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { LeaveTypeBodyDto, LeaveTypeDto } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useAddLeavePresets, useLeaveTypes, useSaveLeaveType } from '@/lib/api/hr-leave';
import { describeLeaveType } from '@/lib/hr-leave';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

export function LeaveTypesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useLeaveTypes();
  const presets = useAddLeavePresets();
  const [editing, setEditing] = useState<LeaveTypeDto | 'new' | null>(null);

  if (q.isPending) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <section className="bg-card rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="font-semibold">Leave types</h2>
          <p className="text-muted-foreground text-sm">
            What people can take, how it is earned, and what happens at the end of the leave year
            (set under Rules).
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            {q.data.length < 4 && (
              <Button
                variant="outline"
                disabled={presets.isPending}
                onClick={() =>
                  presets.mutate(undefined, {
                    onSuccess: () => toast.success('Added the usual leave types'),
                    onError: (e) => toast.error(message(e)),
                  })
                }
              >
                <Sparkles /> Add the usual (CL, SL, EL, LWP)
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditing('new')}>
              <Plus /> New type
            </Button>
          </div>
        )}
      </div>
      {q.data.length === 0 ? (
        <p className="text-muted-foreground px-4 py-6 text-sm">
          No leave types yet. Start with the usual ones and change them to fit.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Leave type</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead className="w-px">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-mono font-semibold">{t.code}</TableCell>
                <TableCell className="font-medium">
                  {t.name} {!t.active && <Badge variant="outline">Archived</Badge>}
                </TableCell>
                <TableCell className="text-muted-foreground whitespace-normal text-xs">
                  {describeLeaveType(t)}
                  {!t.usableOnProbation && ' · after probation'}
                  {t.encashOnExit && ' · paid out on leaving'}
                  {t.countOffDays && ' · counts weekly offs inside'}
                  {t.employmentTypes.length > 0 &&
                    ` · ${t.employmentTypes.map((e) => e.toLowerCase()).join(', ')} only`}
                </TableCell>
                <TableCell>
                  {canEdit && (
                    <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                      Edit
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && (
        <LeaveTypeDialog
          type={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

const BLANK: LeaveTypeBodyDto = {
  code: '',
  name: '',
  paid: true,
  accrual: 'YEARLY',
  accrualDays: 12,
  proRataOnJoin: true,
  carryForwardMax: 0,
  encashUnused: false,
  encashOnExit: false,
  halfDayAllowed: true,
  countOffDays: false,
  usableOnProbation: true,
  allowNegative: false,
  employmentTypes: [],
  active: true,
};

function LeaveTypeDialog({ type, onClose }: { type: LeaveTypeDto | null; onClose: () => void }) {
  const save = useSaveLeaveType(type?.id ?? null);
  const [f, setF] = useState<LeaveTypeBodyDto>(() => (type ? { ...type } : BLANK));
  const [days, setDays] = useState(String(type?.accrualDays ?? BLANK.accrualDays));
  const [carry, setCarry] = useState(
    type?.carryForwardMax === null ? '' : String(type?.carryForwardMax ?? 0),
  );
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof LeaveTypeBodyDto>(k: K, v: LeaveTypeBodyDto[K]) =>
    setF((x) => ({ ...x, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const accrualDays = f.accrual === 'NONE' ? 0 : Number(days);
    if (!Number.isFinite(accrualDays) || accrualDays < 0)
      return setError('Enter the days earned each period.');
    const carryForwardMax = carry.trim() === '' ? null : Number(carry);
    if (carryForwardMax !== null && (!Number.isFinite(carryForwardMax) || carryForwardMax < 0))
      return setError('Carry-forward is a number of days, or empty for no limit.');
    save.mutate(
      {
        ...f,
        code: f.code.trim().toUpperCase(),
        name: f.name.trim(),
        accrualDays,
        carryForwardMax,
      },
      {
        onSuccess: () => {
          toast.success('Leave type saved');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  const sw = (
    k:
      | 'paid'
      | 'proRataOnJoin'
      | 'encashUnused'
      | 'encashOnExit'
      | 'halfDayAllowed'
      | 'countOffDays'
      | 'usableOnProbation'
      | 'allowNegative'
      | 'active',
    label: string,
  ) => (
    <label className="flex items-center gap-2 text-sm">
      <Switch checked={!!f[k]} onCheckedChange={(c) => set(k, c)} /> {label}
    </label>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{type ? `Edit ${type.name}` : 'New leave type'}</DialogTitle>
            <DialogDescription>
              Changes apply to credits not made yet; balances already earned stay.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="lt-code">Code</Label>
              <Input
                id="lt-code"
                className="font-mono uppercase"
                maxLength={8}
                disabled={!!type}
                value={f.code}
                onChange={(e) =>
                  set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="CL"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lt-name">Name</Label>
              <Input
                id="lt-name"
                maxLength={60}
                value={f.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Casual leave"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lt-acc">Earned</Label>
              <Select
                value={f.accrual}
                onValueChange={(v) => set('accrual', v as LeaveTypeBodyDto['accrual'])}
              >
                <SelectTrigger id="lt-acc">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="YEARLY">Each leave year, at its start</SelectItem>
                  <SelectItem value="MONTHLY">Each month, on the 1st</SelectItem>
                  <SelectItem value="NONE">No balance (take as needed)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {f.accrual !== 'NONE' && (
              <div className="space-y-1.5">
                <Label htmlFor="lt-days">
                  Days each {f.accrual === 'MONTHLY' ? 'month' : 'year'}
                </Label>
                <Input
                  id="lt-days"
                  inputMode="decimal"
                  className="tabular"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
            )}
            {f.accrual !== 'NONE' && (
              <div className="space-y-1.5">
                <Label htmlFor="lt-carry">Carry into next year (days)</Label>
                <Input
                  id="lt-carry"
                  inputMode="decimal"
                  className="tabular"
                  value={carry}
                  onChange={(e) => setCarry(e.target.value)}
                  placeholder="Empty = all of it"
                />
              </div>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {sw('paid', 'Paid')}
            {f.accrual !== 'NONE' && sw('proRataOnJoin', 'Pro-rata in the joining period')}
            {f.accrual !== 'NONE' &&
              carry !== '' &&
              sw('encashUnused', 'Pay out what does not carry over')}
            {f.accrual !== 'NONE' && sw('encashOnExit', 'Pay out what is left when someone leaves')}
            {sw('halfDayAllowed', 'Half days allowed')}
            {sw('countOffDays', 'Weekly offs and holidays inside count')}
            {sw('usableOnProbation', 'Usable on probation')}
            {f.accrual !== 'NONE' && sw('allowNegative', 'May go below zero')}
            {type && sw('active', 'In use')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lt-for">For</Label>
            <Select
              value={f.employmentTypes?.length === 1 ? f.employmentTypes[0] : 'ALL'}
              onValueChange={(v) =>
                set('employmentTypes', v === 'ALL' ? [] : [v as 'SALARIED' | 'CONTRACTUAL'])
              }
            >
              <SelectTrigger id="lt-for">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Everyone</SelectItem>
                <SelectItem value="SALARIED">Salaried staff only</SelectItem>
                <SelectItem value="CONTRACTUAL">Contractual staff only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
