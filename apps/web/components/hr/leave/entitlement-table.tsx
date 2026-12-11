'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  STAFF_ROLES,
  type HrPolicyDto,
  type HrPolicyPreviewDto,
  type HrScopeDto,
  type LeaveTypeDto,
  type StaffRole,
} from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { usePreviewHrPolicy, useSaveHrPolicy } from '@/lib/api/hr-settings';
import { businessDate, formatDay } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/hr';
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
  const [from, setFrom] = useState(businessDate());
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
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor="ent-from" className="text-muted-foreground text-xs">
            Changes start on
          </Label>
          <Input
            id="ent-from"
            type="date"
            className="w-40"
            value={from}
            onChange={(e) => setFrom(e.target.value || today)}
          />
        </div>
      )}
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
                      policy={p}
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
      <p className="text-muted-foreground text-xs">
        <Dot /> has carry-over, probation or years-of-service settings. A role with its own
        rule replaces the company&apos;s for its people from the date above; faint numbers still
        follow the company. Click a number to change it.
      </p>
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
  policy,
  type,
  role,
  rule,
  company,
  from,
  canEdit,
}: {
  policy: HrPolicyDto;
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
              policy={policy}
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
  policy,
  type,
  role,
  rule,
  company,
  from,
  onDone,
}: {
  policy: HrPolicyDto;
  type: LeaveTypeDto;
  role: StaffRole;
  rule: EntOverride[] | null;
  company: EntOverride[];
  from: string;
  onDone: () => void;
}) {
  const save = useSaveHrPolicy('leaveEntitlement');
  const preview = usePreviewHrPolicy('leaveEntitlement');
  const current = (rule ?? company).find((o) => o.typeCode === type.code);
  const [eligible, setEligible] = useState(current?.eligible !== false);
  const [days, setDays] = useState(String(current?.accrualDays ?? type.accrualDays));
  const [carryAll, setCarryAll] = useState(current?.carryForwardMax === null);
  const [carry, setCarry] = useState(
    typeof current?.carryForwardMax === 'number' ? String(current.carryForwardMax) : '',
  );
  const [probation, setProbation] = useState<'default' | 'yes' | 'no'>(
    current?.usableOnProbation === undefined ? 'default' : current.usableOnProbation ? 'yes' : 'no',
  );
  const [bonus, setBonus] = useState(current?.tenureBonus ?? []);
  const [impact, setImpact] = useState<HrPolicyPreviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scope: HrScopeDto = { level: 'ROLE', ref: role };

  function entry(): EntOverride | string {
    const e: EntOverride = { typeCode: type.code };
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
    if (probation !== 'default') e.usableOnProbation = probation === 'yes';
    if (bonus.length) e.tenureBonus = bonus;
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

  async function check() {
    const p = payload();
    if (typeof p === 'string') return setError(p);
    setError(null);
    try {
      setImpact(await preview.mutateAsync({ effectiveFrom: from, payload: p, scope }));
    } catch (err) {
      fail(err);
    }
  }
  function submit(p: ReturnType<typeof payload>, done: string) {
    if (typeof p === 'string') return setError(p);
    save.mutate(
      { effectiveFrom: from, payload: p, note: null, scope },
      {
        onSuccess: () => {
          toast.success(`${done}, from ${formatDay(from)}`);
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
          <div className="space-y-1">
            <Label className="text-xs font-medium">Usable on probation</Label>
            <Select value={probation} onValueChange={(v) => setProbation(v as typeof probation)}>
              <SelectTrigger className="w-full" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">
                  As the leave type ({type.usableOnProbation ? 'yes' : 'no'})
                </SelectItem>
                <SelectItem value="yes">Yes</SelectItem>
                <SelectItem value="no">No</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Extra days with years of service</p>
            {bonus.map((b, k) => (
              <div key={k} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 text-xs">
                <Input
                  aria-label="After years"
                  inputMode="numeric"
                  value={b.afterYears}
                  onChange={(e) =>
                    setBonus(
                      bonus.map((x, m) =>
                        m === k ? { ...x, afterYears: Number(e.target.value) || 0 } : x,
                      ),
                    )
                  }
                />
                <Input
                  aria-label="Extra days"
                  inputMode="decimal"
                  value={b.extraDays}
                  onChange={(e) =>
                    setBonus(
                      bonus.map((x, m) =>
                        m === k ? { ...x, extraDays: Number(e.target.value) || 0 } : x,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remove row"
                  onClick={() => setBonus(bonus.filter((_, m) => m !== k))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setBonus([
                  ...bonus,
                  { afterYears: (bonus.at(-1)?.afterYears ?? 0) + 2, extraDays: 1 },
                ])
              }
            >
              <Plus /> After years / extra days
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}
      {impact && (
        <p className="bg-muted rounded-md p-2 text-xs" aria-live="polite">
          {impact.changed.length === 0
            ? 'This changes nobody.'
            : `Changes ${impact.changed.length} of ${impact.considered} people: ${impact.changed
                .slice(0, 4)
                .map((c) => c.name)
                .join(', ')}${impact.changed.length > 4 ? '…' : ''}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={save.isPending} onClick={() => submit(payload(), 'Saved')}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button size="sm" variant="outline" disabled={preview.isPending} onClick={check}>
          Who changes?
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
      <p className="text-muted-foreground text-[0.6875rem]">
        {policy.label}: saved for {ROLE_LABEL[role]} only, from {formatDay(from)}.
      </p>
    </div>
  );
}
