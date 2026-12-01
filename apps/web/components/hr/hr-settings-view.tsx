'use client';

import { CalendarClock, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  PRORATION_BASES,
  type HrPolicyDto,
  type HrPolicyType,
  type IndiaStatutoryDto,
  type PayCyclePolicyDto,
  type ProbationPolicyDto,
} from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SalaryTemplates } from './salary/salary-templates';
import { ApiError } from '@/lib/api/client';
import { useMyPermissions } from '@/lib/api/access';
import { useDeleteHrPolicyVersion, useHrPolicies, useResetHrPolicy, useSaveHrPolicy } from '@/lib/api/hr-settings';
import { useAuth } from '@/lib/auth';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import { describePolicy, nextSlab, orgTimeline, PRORATION_LABEL, ptSlabProblem } from '@/lib/hr-settings';

/**
 * HR Settings: rules that differ per company. Every change starts on a date and holds until the
 * next one, so months already paid keep the rules they were paid under.
 */
export function HrSettingsView() {
  const q = useHrPolicies();
  const { user } = useAuth();
  const perms = useMyPermissions();
  const canEdit = user?.role === 'ADMIN' || perms.data?.hrSettings.level === 'EDIT';
  const canReapply = user?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';

  return (
    <PageBody>
      <PageHeader
        title="HR settings"
        description="Rules that differ from company to company. Each change starts on a date you choose; months already paid keep the rules they were paid under."
      />
      <Tabs defaultValue="salary">
        <TabsList>
          <TabsTrigger value="salary">Salary structure</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
        </TabsList>
        <TabsContent value="salary" className="pt-3">
          <SalaryTemplates canEdit={canEdit} canReapply={canReapply} />
        </TabsContent>
        <TabsContent value="rules" className="pt-3">
          {q.isPending ? (
            <div className="space-y-4" aria-hidden>
              <Skeleton className="h-48 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : (
            <div className="space-y-4">
              {q.data.map((p) => (
                <PolicyCard key={p.type} policy={p} canEdit={canEdit} />
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </PageBody>
  );
}

function PolicyCard({ policy: p, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const reset = useResetHrPolicy(p.type);
  const remove = useDeleteHrPolicyVersion(p.type);
  const timeline = orgTimeline(p);
  const today = businessDate();
  const last = p.versions.reduce<HrPolicyDto['versions'][number] | null>(
    (a, v) => (!a || v.changedAt > a.changedAt ? v : a),
    null,
  );
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

  return (
    <section className="bg-card rounded-xl border" aria-labelledby={`policy-${p.type}`}>
      <div className="space-y-1 border-b px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`policy-${p.type}`} className="text-base font-semibold">
            {p.label}
          </h2>
          {p.highImpact && <Badge variant="destructive">High impact</Badge>}
          {!p.isDefault && <Badge variant="secondary">Changed from default</Badge>}
        </div>
        <p className="text-muted-foreground text-sm">{p.description}</p>
        <p className="text-muted-foreground text-xs">
          Default: {describePolicy(p.type, p.default)}
          {last && (
            <>
              {' '}
              · last changed by {last.changedByName ?? 'someone'} on {formatDate(last.changedAt)}
            </>
          )}
        </p>
      </div>

      <ol className="divide-y text-sm">
        <TimelineRow
          when="Always"
          what={describePolicy(p.type, p.default) + ' (default)'}
          active={!timeline.some((v) => v.effectiveFrom <= today)}
        />
        {timeline.map((v) => {
          const inForce = p.currentVersion?.effectiveFrom === v.effectiveFrom;
          return (
            <TimelineRow
              key={v.effectiveFrom}
              when={`From ${formatDay(v.effectiveFrom)}`}
              what={describePolicy(p.type, v.payload)}
              note={[v.note, v.changedByName && `by ${v.changedByName}`].filter(Boolean).join(' · ')}
              active={inForce}
              upcoming={v.effectiveFrom > today}
              action={
                canEdit && (
                  <ConfirmButton
                    title={`Remove the change from ${formatDay(v.effectiveFrom)}?`}
                    description="The rules before it carry on in its place. This is recorded in the HR history."
                    onConfirm={() =>
                      remove.mutate(
                        { effectiveFrom: v.effectiveFrom, scope: v.scope },
                        { onSuccess: () => toast.success('Change removed'), onError: fail },
                      )
                    }
                  >
                    <Button variant="ghost" size="icon" aria-label={`Remove the change from ${formatDay(v.effectiveFrom)}`}>
                      <Trash2 />
                    </Button>
                  </ConfirmButton>
                )
              }
            />
          );
        })}
      </ol>

      {canEdit && (
        <div className="border-t px-4 py-3">
          {editing ? (
            <PolicyEditor policy={p} onDone={() => setEditing(false)} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEditing(true)}>
                <CalendarClock /> Change from a date
              </Button>
              {!p.isDefault && (
                <ConfirmButton
                  title="Back to the default from today?"
                  description="Earlier dates keep the rules that applied then."
                  confirmLabel="Reset"
                  onConfirm={() => reset.mutate(undefined, { onSuccess: () => toast.success('Back to the default'), onError: fail })}
                >
                  <Button variant="ghost" disabled={reset.isPending}>
                    <RotateCcw /> Reset to default
                  </Button>
                </ConfirmButton>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TimelineRow({
  when,
  what,
  note,
  active,
  upcoming,
  action,
}: {
  when: string;
  what: string;
  note?: string;
  active: boolean;
  upcoming?: boolean;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium">{when}:</span> {what}
        </p>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
      {active && <Badge>In force</Badge>}
      {upcoming && <Badge variant="outline">Upcoming</Badge>}
      {action}
    </li>
  );
}

// ---- editing ----

function PolicyEditor({ policy: p, onDone }: { policy: HrPolicyDto; onDone: () => void }) {
  const save = useSaveHrPolicy(p.type);
  const [from, setFrom] = useState(businessDate());
  const [note, setNote] = useState('');
  const [payload, setPayload] = useState<unknown>(() => structuredClone(p.current));
  const [error, setError] = useState<string | null>(null);
  const problem = clientProblem(p.type, payload);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return setError(problem);
    setError(null);
    save.mutate(
      { effectiveFrom: from, payload, note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success(`Saved, from ${formatDay(from)}`);
          onDone();
        },
        onError: (err) => {
          if (err instanceof ApiError) {
            const first = Object.entries(err.fieldErrors)[0];
            setError(first ? `${first[0].replace(/^payload\.?/, '') || 'Value'}: ${first[1]}` : err.message);
          } else setError('Something went wrong. Please try again.');
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {p.type === 'statutory.in' && (
        <StatutoryEditor value={payload as IndiaStatutoryDto} onChange={setPayload} />
      )}
      {p.type === 'probation' && <ProbationEditor value={payload as ProbationPolicyDto} onChange={setPayload} />}
      {p.type === 'payCycle' && <PayCycleEditor value={payload as PayCyclePolicyDto} onChange={setPayload} />}

      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor={`${p.type}-from`}>Starts on</Label>
          <Input id={`${p.type}-from`} type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${p.type}-note`}>Note (optional)</Label>
          <Input
            id={`${p.type}-note`}
            maxLength={300}
            placeholder="Why, e.g. a government notification"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {p.highImpact && (
        <p className="text-muted-foreground text-xs">
          This changes pay. Salaries already set keep their figures until their CTC is re-applied.
        </p>
      )}
      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending || !from}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function clientProblem(type: HrPolicyType, payload: unknown): string | null {
  if (type !== 'statutory.in') return null;
  const p = payload as IndiaStatutoryDto;
  for (const [state, rule] of Object.entries(p.pt)) {
    const wrong = ptSlabProblem(rule.slabs);
    if (wrong) return `Professional tax (${state === 'DEFAULT' ? 'all states' : state}): ${wrong}`;
  }
  return null;
}

/** A number typed as text, so a half-typed "1." or an empty box is allowed while editing. */
function NumberField({
  id,
  label,
  value,
  onChange,
  suffix,
  prefix,
  scale = 1,
  placeholder,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  suffix?: string;
  prefix?: string;
  /** Shown value = stored × scale (rates are stored 0.12 and shown 12). */
  scale?: number;
  placeholder?: string;
}) {
  // Local text, so a half-typed "1." or an empty box is allowed; rows remount when slabs move.
  const [text, setText] = useState(() =>
    value === null || !Number.isFinite(value) ? '' : String(+(value * scale).toFixed(4)),
  );
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        {prefix && <span className="text-muted-foreground text-sm">{prefix}</span>}
        <Input
          id={id}
          inputMode="decimal"
          className="tabular"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const t = e.target.value.trim();
            onChange(t === '' ? null : Number(t) / scale);
          }}
        />
        {suffix && <span className="text-muted-foreground text-sm">{suffix}</span>}
      </div>
    </div>
  );
}

const num = (v: number | null): number => (v === null ? NaN : v);

function StatutoryEditor({ value: v, onChange }: { value: IndiaStatutoryDto; onChange: (v: IndiaStatutoryDto) => void }) {
  const [newState, setNewState] = useState('');
  const set = (fn: (d: IndiaStatutoryDto) => void) => {
    const d = structuredClone(v);
    fn(d);
    onChange(d);
  };
  const states = ['DEFAULT', ...Object.keys(v.pt).filter((s) => s !== 'DEFAULT').sort()];

  return (
    <div className="space-y-5">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">EPF</legend>
        <div className="grid gap-3 sm:grid-cols-4">
          <NumberField id="epf-ee" label="Employee" suffix="%" scale={100} value={v.epf.employeeRate} onChange={(x) => set((d) => void (d.epf.employeeRate = num(x)))} />
          <NumberField id="epf-er" label="Employer" suffix="%" scale={100} value={v.epf.employerRate} onChange={(x) => set((d) => void (d.epf.employerRate = num(x)))} />
          <NumberField id="epf-eps" label="Of which EPS" suffix="%" scale={100} value={v.epf.epsRate} onChange={(x) => set((d) => void (d.epf.epsRate = num(x)))} />
          <NumberField id="epf-ceiling" label="Wage ceiling a month" prefix="₹" value={v.epf.wageCeiling} onChange={(x) => set((d) => void (d.epf.wageCeiling = num(x)))} />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="epf-cap" checked={v.epf.capAtCeiling} onCheckedChange={(c) => set((d) => void (d.epf.capAtCeiling = c))} />
          <Label htmlFor="epf-cap" className="text-sm font-normal">
            Work EPF out on the ceiling at most (off: on the full Basic + DA)
          </Label>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">ESI</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField id="esi-ee" label="Employee" suffix="%" scale={100} value={v.esi.employeeRate} onChange={(x) => set((d) => void (d.esi.employeeRate = num(x)))} />
          <NumberField id="esi-er" label="Employer" suffix="%" scale={100} value={v.esi.employerRate} onChange={(x) => set((d) => void (d.esi.employerRate = num(x)))} />
          <NumberField id="esi-ceiling" label="Covered up to (monthly gross)" prefix="₹" value={v.esi.wageCeiling} onChange={(x) => set((d) => void (d.esi.wageCeiling = num(x)))} />
        </div>
        <p className="text-muted-foreground text-xs">
          Payroll warns, and never blocks, when a covered employee has no ESI number.
        </p>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Professional tax</legend>
        <p className="text-muted-foreground text-xs">
          By band of monthly gross. Below the first band, no tax. Each band starts right after the one before; the last has no upper end. An
          employee pays by their work state; states without their own bands use the default.
        </p>
        {states.map((state) => (
          <PtSlabsEditor
            key={state}
            state={state}
            slabs={v.pt[state]!.slabs}
            onChange={(slabs) => set((d) => void (d.pt[state] = { ...d.pt[state]!, slabs }))}
            onRemoveState={state === 'DEFAULT' ? undefined : () => set((d) => void delete d.pt[state])}
          />
        ))}
        <div className="flex items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="pt-new-state" className="text-xs">
              Bands for a state (2-letter code)
            </Label>
            <Input
              id="pt-new-state"
              className="w-24 uppercase"
              maxLength={2}
              placeholder="MH"
              value={newState}
              onChange={(e) => setNewState(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={newState.length !== 2 || newState in v.pt}
            onClick={() => {
              set((d) => void (d.pt[newState] = { slabs: structuredClone(d.pt['DEFAULT']?.slabs ?? []) }));
              setNewState('');
            }}
          >
            <Plus /> Add state
          </Button>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Code on Wages</legend>
        <div className="max-w-xs">
          <NumberField
            id="wage-share"
            label="Basic + DA must be at least this share of gross"
            suffix="%"
            scale={100}
            value={v.minWageShare}
            onChange={(x) => set((d) => void (d.minWageShare = num(x)))}
          />
        </div>
      </fieldset>
    </div>
  );
}

function PtSlabsEditor({
  state,
  slabs,
  onChange,
  onRemoveState,
}: {
  state: string;
  slabs: IndiaStatutoryDto['pt'][string]['slabs'];
  onChange: (s: IndiaStatutoryDto['pt'][string]['slabs']) => void;
  onRemoveState: (() => void) | undefined;
}) {
  const problem = ptSlabProblem(slabs);
  const edit = (i: number, patch: Partial<(typeof slabs)[number]>) => onChange(slabs.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{state === 'DEFAULT' ? 'All states (default)' : state}</p>
        {onRemoveState && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemoveState}>
            <X /> Remove {state}
          </Button>
        )}
      </div>
      {slabs.map((s, i) => (
        <div key={`${i}/${slabs.length}`} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
          <NumberField id={`pt-${state}-${i}-from`} label={i === 0 ? 'Monthly gross from' : 'From'} prefix="₹" value={s.from} onChange={(x) => edit(i, { from: num(x) })} />
          {i === slabs.length - 1 ? (
            <div className="space-y-1.5">
              <span className="text-xs font-medium">To</span>
              <p className="text-muted-foreground flex h-9 items-center text-sm">and above</p>
            </div>
          ) : (
            <NumberField id={`pt-${state}-${i}-to`} label="To" prefix="₹" value={s.to} onChange={(x) => edit(i, { to: num(x) })} />
          )}
          <NumberField id={`pt-${state}-${i}-amount`} label="Tax a month" prefix="₹" value={s.amount} onChange={(x) => edit(i, { amount: num(x) })} />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove slab ${i + 1}`}
            onClick={() => {
              const next = slabs.filter((_, j) => j !== i);
              if (next.length) next[next.length - 1] = { ...next[next.length - 1]!, to: null };
              onChange(next);
            }}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange(nextSlab(slabs))}>
        <Plus /> Add slab
      </Button>
      {problem && <p className="text-danger text-xs">{problem}</p>}
    </div>
  );
}

function ProbationEditor({ value: v, onChange }: { value: ProbationPolicyDto; onChange: (v: ProbationPolicyDto) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <NumberField id="prob-months" label="Probation (months, 0 = none)" value={v.months} onChange={(x) => onChange({ ...v, months: num(x) })} />
      <NumberField id="prob-notice" label="Notice on probation (days)" value={v.noticeDaysOnProbation} onChange={(x) => onChange({ ...v, noticeDaysOnProbation: num(x) })} />
      <NumberField id="prob-notice-c" label="Notice after confirmation (days)" value={v.noticeDaysConfirmed} onChange={(x) => onChange({ ...v, noticeDaysConfirmed: num(x) })} />
    </div>
  );
}

function PayCycleEditor({ value: v, onChange }: { value: PayCyclePolicyDto; onChange: (v: PayCyclePolicyDto) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
      <div className="space-y-1.5">
        <Label htmlFor="pay-basis" className="text-xs">
          A day&apos;s pay is the monthly salary divided by
        </Label>
        <Select value={v.prorationBasis} onValueChange={(x) => onChange({ ...v, prorationBasis: x as PayCyclePolicyDto['prorationBasis'] })}>
          <SelectTrigger id="pay-basis">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRORATION_BASES.map((b) => (
              <SelectItem key={b} value={b}>
                {PRORATION_LABEL[b]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <NumberField id="pay-day" label="Paid on day (of next month)" value={v.payDay} onChange={(x) => onChange({ ...v, payDay: num(x) })} />
    </div>
  );
}
