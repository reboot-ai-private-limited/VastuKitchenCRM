'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  STAFF_ROLES,
  type HrPolicyDto,
  type HrScopeDto,
  type LeaveTypeDto,
  type StaffRole,
} from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useStaffOptions } from '@/lib/api/hr';
import { useLeaveTypes } from '@/lib/api/hr-leave';
import { useSaveHrPolicy } from '@/lib/api/hr-settings';
import { businessDate } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/hr';
import { SIMPLE_POLICY_BASE_DATE } from '@vastu/contracts';
import { cellOf, cellText, withCell, type EntOverride } from '@/lib/hr-entitlement';
import { cn } from '@/lib/utils';

const overridesOf = (payload: unknown): EntOverride[] =>
  (payload as { overrides?: EntOverride[] } | null)?.overrides ?? [];
const fail = (e: unknown) =>
  toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * Leave by role as one table: a row for the company and for each role, a column per
 * leave type. A cell shows what that role gets; faint means "same as the company".
 */
export function EntitlementTable({
  policy: p,
  canEdit,
}: {
  policy: HrPolicyDto;
  canEdit: boolean;
}) {
  const types = (useLeaveTypes().data ?? []).filter((t) => t.active && t.accrual !== 'NONE');
  const staff = useStaffOptions();
  const from = SIMPLE_POLICY_BASE_DATE;
  const today = businessDate();
  const company = overridesOf(p.current);

  // The rule in force today for each role; none = it follows the company.
  const ruleOf = (role: StaffRole): EntOverride[] | null => {
    const v = p.versions
      .filter((x) => x.scope.level === 'ROLE' && x.scope.ref === role && x.effectiveFrom <= today)
      .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
    return v ? overridesOf(v.payload) : null;
  };
  const headcount = (role: StaffRole) =>
    (staff.data?.items ?? []).filter((u) => u.role === role).length;
  const rows = STAFF_ROLES.filter((r) => headcount(r) > 0 || ruleOf(r) !== null);

  if (types.length === 0)
    return (
      <p className="text-muted-foreground text-sm">Add leave types first (Leave → Leave types).</p>
    );
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="bg-card sticky left-0 min-w-36">Role</TableHead>
              {types.map((t) => (
                <TableHead key={t.code} className="text-center">
                  <span className="block">{t.code}</span>
                  <span className="text-muted-foreground block text-[0.6875rem] font-normal">
                    a {t.accrual === 'MONTHLY' ? 'month' : 'year'}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="bg-card sticky left-0 font-semibold">Company</TableCell>
              {types.map((t) => {
                const c = cellOf(t, company);
                return (
                  <TableCell key={t.code} className="text-center font-medium tabular-nums">
                    {cellText(c)}
                    {c.extras && <Dot />}
                  </TableCell>
                );
              })}
            </TableRow>
            {rows.map((r) => {
              const rule = ruleOf(r);
              const people = headcount(r);
              return (
                <TableRow key={r}>
                  <TableCell className="bg-card sticky left-0">
                    <span className="font-medium">{ROLE_LABEL[r]}</span>
                    <span className="text-muted-foreground block text-[0.6875rem]">
                      {rule === null ? 'same as company' : 'own rule'} · {people}{' '}
                      {people === 1 ? 'person' : 'people'}
                    </span>
                  </TableCell>
                  {types.map((t) => (
                    <Cell
                      key={t.code}
                      type={t}
                      role={r}
                      rule={rule}
                      company={company}
                      from={from}
                      canEdit={canEdit}
                    />
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {rows.length === 0 && (
        <p className="text-sm">
          No role has people yet. Add people under Employees.
        </p>
      )}
    </div>
  );
}

const Dot = () => (
  <span
    className="bg-primary ml-1 inline-block size-1.5 rounded-full align-middle"
    aria-label="has extra settings"
  />
);

function Cell({
  type,
  role,
  rule,
  company,
  from,
  canEdit,
}: {
  type: LeaveTypeDto;
  role: StaffRole;
  rule: EntOverride[] | null;
  company: EntOverride[];
  from: string;
  canEdit: boolean;
}) {
  const [open, setOpen] = useState(false);
  const c = cellOf(type, rule ?? company);
  const shown = (
    <span className={cn('tabular-nums', rule === null ? 'text-muted-foreground' : 'font-medium')}>
      {cellText(c)}
      {c.extras && <Dot />}
    </span>
  );
  if (!canEdit) return <TableCell className="text-center">{shown}</TableCell>;
  return (
    <TableCell className="text-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="hover:bg-muted min-w-10 rounded px-2 py-1"
            aria-label={`${ROLE_LABEL[role]} ${type.code}`}
          >
            {shown}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 text-left" align="center">
          {open && (
            <CellForm
              type={type}
              role={role}
              rule={rule}
              company={company}
              from={from}
              onDone={() => setOpen(false)}
            />
          )}
        </PopoverContent>
      </Popover>
    </TableCell>
  );
}

function CellForm({
  type,
  role,
  rule,
  company,
  from,
  onDone,
}: {
  type: LeaveTypeDto;
  role: StaffRole;
  rule: EntOverride[] | null;
  company: EntOverride[];
  from: string;
  onDone: () => void;
}) {
  const save = useSaveHrPolicy('leaveEntitlement');
  const current = (rule ?? company).find((o) => o.typeCode === type.code);
  const [eligible, setEligible] = useState(current?.eligible !== false);
  const [days, setDays] = useState(String(current?.accrualDays ?? type.accrualDays));
  const [carryAll, setCarryAll] = useState(current?.carryForwardMax === null);
  const [carry, setCarry] = useState(
    typeof current?.carryForwardMax === 'number' ? String(current.carryForwardMax) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const scope: HrScopeDto = { level: 'ROLE', ref: role };

  function entry(): EntOverride | string {
    // Settings this form no longer shows (probation use, service-year bonus) are kept as they were.
    const e: EntOverride = { typeCode: type.code };
    if (current?.usableOnProbation !== undefined) e.usableOnProbation = current.usableOnProbation;
    if (current?.tenureBonus?.length) e.tenureBonus = current.tenureBonus;
    if (!eligible) return { ...e, eligible: false };
    const d = Number(days);
    if (days.trim() === '' || !Number.isFinite(d) || d < 0 || !Number.isInteger(d * 4))
      return 'Days: use a whole, half or quarter number.';
    if (d !== type.accrualDays) e.accrualDays = d;
    if (carryAll) e.carryForwardMax = null;
    else if (carry.trim() !== '') {
      const n = Number(carry);
      if (!Number.isFinite(n) || n < 0) return 'Carries over: a number of days.';
      e.carryForwardMax = n;
    }
    return e;
  }
  const payload = () => {
    const e = entry();
    return typeof e === 'string'
      ? e
      : {
          overrides: withCell(
            rule,
            company,
            type.code,
            Object.keys(e).length > 1 ? e : rule === null ? null : e,
          ),
        };
  };

  function submit(p: ReturnType<typeof payload>, done: string) {
    if (typeof p === 'string') return setError(p);
    save.mutate(
      { effectiveFrom: from, payload: p, note: null, scope },
      {
        onSuccess: () => {
          toast.success(done);
          onDone();
        },
        onError: fail,
      },
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">
        {ROLE_LABEL[role]} · {type.name}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={eligible} onCheckedChange={setEligible} /> Part of their leave
      </label>
      {eligible && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="cf-days" className="text-xs font-medium">
                Days a {type.accrual === 'MONTHLY' ? 'month' : 'year'}
              </Label>
              <Input
                id="cf-days"
                inputMode="decimal"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cf-carry" className="text-xs font-medium">
                Carries over
              </Label>
              <Input
                id="cf-carry"
                inputMode="decimal"
                disabled={carryAll}
                placeholder={type.carryForwardMax === null ? 'all' : String(type.carryForwardMax)}
                value={carry}
                onChange={(e) => setCarry(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={carryAll} onCheckedChange={(c) => setCarryAll(c === true)} /> All
            unused days carry over
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={save.isPending} onClick={() => submit(payload(), 'Saved')}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        {rule !== null && (
          <Button
            size="sm"
            variant="ghost"
            disabled={save.isPending}
            onClick={() =>
              submit(
                { overrides: withCell(rule, company, type.code, null) },
                "Back to the company's",
              )
            }
          >
            Company&apos;s
          </Button>
        )}
      </div>
    </div>
  );
}
