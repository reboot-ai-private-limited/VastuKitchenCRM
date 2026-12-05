'use client';

import { CalendarClock, ChevronRight, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  stateLabel,
  PRORATION_BASES,
  type HrPolicyDto,
  type HrPolicyPreviewDto,
  type HrPolicyType,
  type HrScopeDto,
  type IndiaStatutoryDto,
  type PayCyclePolicyDto,
  type ProbationPolicyDto,
  type AttendancePolicyDto,
  type WeeklyOffPolicyDto,
  type IncomeTaxPolicyDto,
  type LeaveEntitlementPolicyDto,
  type OvertimePolicyDto,
} from '@vastu/contracts';
import { StatePicker } from '@/components/common/state-picker';
import { ConfirmButton } from '@/components/common/confirm-button';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { ListRow, NoteBox, Panel } from './ui/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { SalaryTemplates } from './salary/salary-templates';
import { ApiError } from '@/lib/api/client';
import { useMyPermissions } from '@/lib/api/access';
import {
  useDeleteHrPolicyVersion,
  useHrPolicies,
  usePreviewHrPolicy,
  useResetHrPolicy,
  useSaveHrPolicy,
} from '@/lib/api/hr-settings';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import {
  describePolicy,
  policyFacts,
  SETTINGS_GROUPS,
  masterGroup,
  type SettingsGroup,
  SETTINGS_ITEMS,
  masterSection,
  nextSlab,
  offRuleText,
  orgTimeline,
  parseOffRule,
  PRORATION_LABEL,
  ptSlabProblem,
  WEEKDAY_CODES,
  type WeekdayCode,
} from '@/lib/hr-settings';
import { HolidaysPanel } from './attendance/holidays-panel';
import { LeaveTypesPanel } from './leave/leave-types-panel';
import { useLeaveTypes } from '@/lib/api/hr-leave';
import { DocumentTypesPanel } from './documents/document-types-panel';
import { LetterTemplatesPanel } from './documents/letter-templates-panel';
import { EmployeeCodePanel } from './employee-code/employee-code-panel';
import { LocationsPanel } from './biometric/locations-panel';
import { DevicesPanel } from './biometric/devices-panel';
import { PresetsPanel } from './presets/presets-panel';
import { DepartmentsPanel } from './departments/departments-panel';
import { RolesPanel } from './roles/roles-panel';
import { DesignationsPanel } from './designations/designations-panel';
import { EntitlementTable } from './leave/entitlement-table';
import { ScopedRules } from './rules/scoped-rules';

/**
 * HR Settings: rules that differ per company. Every change starts on a date and holds until the
 * next one, so months already paid keep the rules they were paid under. One section at a time,
 * grouped by what it is about; the section is in the address so it can be linked.
 */
export function HrSettingsView() {
  const q = useHrPolicies();
  const { user } = useAuth();
  const perms = useMyPermissions();
  const router = useRouter();
  const search = useSearchParams();
  const current = masterSection(search.get('section'));
  const listed = masterGroup(search.get('group'));
  const canEdit = user?.role === 'ADMIN' || perms.data?.hrSettings.level === 'EDIT';
  const canReapply = user?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';
  const go = (id: string) => router.replace(`/hr/masters?section=${id}`, { scroll: false });
  if (!current) return listed?.layout === 'rows' ? <GroupPage group={listed} /> : <MastersHub />;
  const item = SETTINGS_ITEMS.find((i) => i.id === current)!;
  const policy = item.policy ? q.data?.find((p) => p.type === item.policy) : undefined;

  const group = SETTINGS_GROUPS.find((g) => g.items.some((i) => i.id === current))!;
  return (
    <PageBody>
      <div>
        <p className="text-muted-foreground mb-3 text-xs">
          <button type="button" className="text-primary" onClick={() => router.replace('/hr/masters', { scroll: false })}>
            HR Masters
          </button>{' '}
          ›{' '}
          {group.layout === 'rows' ? (
            <>
              <button type="button" className="text-primary" onClick={() => router.replace(`/hr/masters?group=${group.slug}`, { scroll: false })}>
                {group.label}
              </button>{' '}
              › {item.label}
            </>
          ) : (
            group.label
          )}
        </p>
        <PageHeader
          title={group.label}
          description={`${group.description} Each change starts on a date you choose; months already paid keep the rules they were paid under.`}
        />
      </div>
      {group.items.length > 1 && (
        <nav aria-label={group.label} className="flex flex-wrap gap-1.5">
          {group.items.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => go(i.id)}
              aria-current={i.id === current ? 'page' : undefined}
              className={cn(
                'rounded-md border px-3 py-1.5 text-sm transition-colors',
                i.id === current
                  ? 'border-[#c6e3d8] bg-accent text-accent-foreground font-medium'
                  : 'text-muted-foreground hover:bg-accent/50 bg-card',
              )}
            >
              {i.label}
            </button>
          ))}
        </nav>
      )}
      <div className="grid items-start gap-5">
        <div className="min-w-0">
          {current === 'salary' && <SalaryTemplates canEdit={canEdit} canReapply={canReapply} />}
          {current === 'holidays' && <HolidaysPanel canEdit={canEdit} />}
          {current === 'presets' && <PresetsPanel />}
          {current === 'departments' && <DepartmentsPanel canEdit={canEdit} />}
          {current === 'designations' && <DesignationsPanel canEdit={canEdit} />}
          {current === 'roles' && <RolesPanel />}
          {current === 'locations' && <LocationsPanel canEdit={canEdit} />}
          {current === 'devices' && <DevicesPanel canEdit={canEdit} />}
          {current === 'employeeCode' && <EmployeeCodePanel canEdit={canEdit} />}
          {current === 'documentTypes' && <DocumentTypesPanel canEdit={canEdit} />}
          {current === 'letterTemplates' && <LetterTemplatesPanel canEdit={canEdit} />}
          {current === 'leaveTypes' && <LeaveTypesPanel canEdit={canEdit} />}
          {item.policy &&
            (q.isPending ? (
              <Skeleton className="h-48 w-full rounded-xl" aria-hidden />
            ) : q.isError ? (
              <ErrorState error={q.error} onRetry={() => q.refetch()} />
            ) : policy ? (
              <PolicyCard key={`${policy.type}:${item.id}`} policy={policy} canEdit={canEdit} only={item.only} sections={item.sections} inline={item.inline} />
            ) : null)}
        </div>
      </div>
    </PageBody>
  );
}

/** The Masters landing page: each group with what it holds; a click opens its first section. */
function MastersHub() {
  const router = useRouter();
  return (
    <PageBody>
      <PageHeader
        title="HR Masters"
        description="Set up your company once, before onboarding employees. Changes start on a date you choose."
      />
      <Panel>
        {SETTINGS_GROUPS.map((g) => (
          <ListRow
            key={g.slug}
            title={g.label}
            sub={`${g.description} ${g.items.map((i) => i.label).join(' · ')}`}
            onClick={() => router.push(g.layout === 'rows' ? `/hr/masters?group=${g.slug}` : `/hr/masters?section=${g.items[0]!.id}`)}
          />
        ))}
      </Panel>
    </PageBody>
  );
}

/** A category that is a list of screens: id, title, one line, a chevron. */
function GroupPage({ group }: { group: SettingsGroup }) {
  const router = useRouter();
  return (
    <PageBody>
      <div>
        <p className="text-muted-foreground mb-3 text-xs">
          <button type="button" className="text-primary" onClick={() => router.replace('/hr/masters', { scroll: false })}>
            HR Masters
          </button>{' '}
          › {group.label}
        </p>
        <PageHeader title={group.label} description={group.description} />
      </div>
      <Panel>
        {group.items.map((i) => (
          <ListRow
            key={i.id}
            title={i.label}
            sub={i.description}
            onClick={() => router.push(`/hr/masters?section=${i.id}`)}
          />
        ))}
      </Panel>
      {group.note && <NoteBox>{group.note}</NoteBox>}
    </PageBody>
  );
}

function PolicyCard({
  policy: p,
  canEdit,
  only,
  sections,
  inline,
}: {
  policy: HrPolicyDto;
  canEdit: boolean;
  only?: string[] | undefined;
  sections?: string[] | undefined;
  /** The form is shown straight away; there is no "change" button to press first. */
  inline?: boolean | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const formOpen = canEdit && (inline || editing);
  const reset = useResetHrPolicy(p.type);
  const remove = useDeleteHrPolicyVersion(p.type);
  const timeline = orgTimeline(p);
  const today = businessDate();
  const last = p.versions.reduce<HrPolicyDto['versions'][number] | null>(
    (a, v) => (!a || v.changedAt > a.changedAt ? v : a),
    null,
  );
  const fail = (e: unknown) =>
    toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const upcoming = timeline.filter((v) => v.effectiveFrom > today);
  const earlier = timeline.filter(
    (v) => v.effectiveFrom <= today && v.effectiveFrom !== p.currentVersion?.effectiveFrom,
  );

  return (
    <section className="space-y-4" aria-labelledby={`policy-${p.type}`}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`policy-${p.type}`} className="text-lg font-semibold">
            {p.label}
          </h2>
          {p.highImpact && <Badge variant="destructive">High impact</Badge>}
        </div>
        <p className="text-muted-foreground max-w-prose text-sm">{p.description}</p>
      </div>

      <div className="bg-card space-y-4 rounded-[10px] border p-[18px]">
        <div className="space-y-3">
          <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            In force now
            {p.isDefault
              ? ' · default'
              : p.currentVersion
                ? ` · from ${formatDay(p.currentVersion.effectiveFrom)}`
                : ''}
          </p>
          {!(canEdit && inline) && (
            <FactsForm
              facts={policyFacts(p.type, p.currentVersion ? p.currentVersion.payload : p.default).filter(
                (f) => !only || only.includes(f.label),
              )}
            />
          )}
          {last && !p.isDefault && (
            <p className="text-muted-foreground text-xs">
              Last changed by {last.changedByName ?? 'someone'} on {formatDate(last.changedAt)}
            </p>
          )}
        </div>
        {upcoming.length > 0 && (
          <ol className="divide-y rounded-lg border text-sm">
            {upcoming.map((v) => (
              <TimelineRow
                key={v.effectiveFrom}
                when={`From ${formatDay(v.effectiveFrom)}`}
                what={describePolicy(p.type, v.payload)}
                note={[v.note, v.changedByName && `by ${v.changedByName}`]
                  .filter(Boolean)
                  .join(' · ')}
                active={false}
                upcoming
                action={canEdit && <RemoveVersion v={v} onRemove={remove} fail={fail} />}
              />
            ))}
          </ol>
        )}
        {canEdit && !formOpen && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setEditing(true)}>
              <CalendarClock /> Change from a date
            </Button>
            {!p.isDefault && (
              <ConfirmButton
                title="Back to the default from today?"
                description="Earlier dates keep the rules that applied then."
                confirmLabel="Reset"
                onConfirm={() =>
                  reset.mutate(undefined, {
                    onSuccess: () => toast.success('Back to the default'),
                    onError: fail,
                  })
                }
              >
                <Button variant="ghost" disabled={reset.isPending}>
                  <RotateCcw /> Reset to default
                </Button>
              </ConfirmButton>
            )}
          </div>
        )}
        {formOpen && (
          <PolicyEditor
            policy={p}
            sections={sections}
            inline={inline}
            onDone={() => setEditing(false)}
          />
        )}
        {canEdit && inline && !p.isDefault && (
          <ConfirmButton
            title="Back to the default from today?"
            description="Earlier dates keep the rules that applied then."
            confirmLabel="Reset"
            onConfirm={() =>
              reset.mutate(undefined, {
                onSuccess: () => toast.success('Back to the default'),
                onError: fail,
              })
            }
          >
            <Button variant="ghost" disabled={reset.isPending}>
              <RotateCcw /> Reset to default
            </Button>
          </ConfirmButton>
        )}
        {earlier.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="text-muted-foreground hover:text-foreground group flex items-center gap-1 text-xs">
              <ChevronRight
                className="size-3.5 transition-transform group-data-[state=open]:rotate-90"
                aria-hidden
              />{' '}
              Earlier changes ({earlier.length})
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ol className="mt-2 divide-y rounded-lg border text-sm">
                {earlier.map((v) => (
                  <TimelineRow
                    key={v.effectiveFrom}
                    when={`From ${formatDay(v.effectiveFrom)}`}
                    what={describePolicy(p.type, v.payload)}
                    note={[v.note, v.changedByName && `by ${v.changedByName}`]
                      .filter(Boolean)
                      .join(' · ')}
                    active={false}
                    action={canEdit && <RemoveVersion v={v} onRemove={remove} fail={fail} />}
                  />
                ))}
              </ol>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      {p.type === 'leaveEntitlement' && <EntitlementTable policy={p} canEdit={canEdit} />}
      {p.scopes.length > 1 && (canEdit || p.versions.some((v) => v.scope.level !== 'ORG')) && (
        <ScopedRules
          policy={p}
          canEdit={canEdit}
          defaultRow={{
            rule: describePolicy(p.type, p.currentVersion ? p.currentVersion.payload : p.default),
            payload: p.currentVersion ? p.currentVersion.payload : p.default,
            from: p.currentVersion?.effectiveFrom ?? null,
            onEdit: null,
          }}
          exclude={p.type === 'leaveEntitlement' ? ['DESIGNATION'] : []}
          renderEditor={(targets, onDone) => (
            <PolicyEditor policy={p} targets={targets} onDone={onDone} />
          )}
        />
      )}
    </section>
  );
}

/** The prototype's read-only form: label above a boxed value, two columns. */
function FactsForm({ facts }: { facts: Array<{ label: string; value: string }> }) {
  if (facts.every((f) => f.label === '')) return <Facts facts={facts} />;
  return (
    <dl className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
      {facts.map((f) => (
        <div key={f.label}>
          <dt className="mb-1 text-xs font-semibold">{f.label}</dt>
          <dd className="bg-muted/40 min-h-[2.3125rem] rounded-[7px] border px-2.5 py-2 text-sm">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A rule as label / value lines. */
export function Facts({ facts }: { facts: Array<{ label: string; value: string }> }) {
  if (facts.every((f) => f.label === ''))
    return (
      <ul className="list-disc space-y-0.5 pl-4 text-sm">
        {facts.map((f) => (
          <li key={f.value}>{f.value}</li>
        ))}
      </ul>
    );
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
      {facts.map((f) => (
        <div key={f.label} className="contents">
          <dt className="text-muted-foreground">{f.label}</dt>
          <dd className="font-medium">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One block of a long form: a bold title with a one-line summary, closed until asked for. */
function EditorSection({
  title,
  summary,
  defaultOpen,
  children,
}: {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="rounded-lg border">
      <CollapsibleTrigger className="hover:bg-accent/40 group flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left">
        <ChevronRight
          className="text-muted-foreground size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90"
          aria-hidden
        />
        <span className="text-sm font-semibold">{title}</span>
        {summary && (
          <span className="text-muted-foreground truncate text-xs group-data-[state=open]:hidden">
            {summary}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 border-t px-3 py-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function RemoveVersion({
  v,
  onRemove,
  fail,
}: {
  v: HrPolicyDto['versions'][number];
  onRemove: ReturnType<typeof useDeleteHrPolicyVersion>;
  fail: (e: unknown) => void;
}) {
  return (
    <ConfirmButton
      title={`Remove the change from ${formatDay(v.effectiveFrom)}?`}
      description="The rules before it carry on in its place. This is recorded in the HR history."
      onConfirm={() =>
        onRemove.mutate(
          { effectiveFrom: v.effectiveFrom, scope: v.scope },
          { onSuccess: () => toast.success('Change removed'), onError: fail },
        )
      }
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove the change from ${formatDay(v.effectiveFrom)}`}
      >
        <Trash2 />
      </Button>
    </ConfirmButton>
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

export function PolicyEditor({
  policy: p,
  onDone,
  targets,
  sections,
  inline,
}: {
  policy: HrPolicyDto;
  onDone: () => void;
  /** Statutory only: which blocks of the rule this form shows (all when omitted). */
  sections?: string[] | undefined;
  /** Always on screen: there is nothing to cancel. */
  inline?: boolean | undefined;
  /** Rules for specific people: one version per target. Empty = the whole company. */ targets?: HrScopeDto[];
}) {
  const save = useSaveHrPolicy(p.type);
  const preview = usePreviewHrPolicy(p.type);
  const [impact, setImpact] = useState<HrPolicyPreviewDto | null>(null);
  const scopes: HrScopeDto[] = targets?.length ? targets : [{ level: 'ORG', ref: null }];
  const [from, setFrom] = useState(businessDate());
  const [note, setNote] = useState('');
  const [payload, setPayload] = useState<unknown>(() => structuredClone(p.current));
  const [error, setError] = useState<string | null>(null);
  const problem = clientProblem(p.type, payload);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return setError(problem);
    setError(null);
    const fail = (err: unknown) => {
      if (err instanceof ApiError) {
        const first = Object.entries(err.fieldErrors)[0];
        setError(
          first ? `${first[0].replace(/^payload\.?/, '') || 'Value'}: ${first[1]}` : err.message,
        );
      } else setError('Something went wrong. Please try again.');
    };
    // One version per target, in turn; the first failure stops the rest and says why.
    void (async () => {
      try {
        for (const scope of scopes)
          await save.mutateAsync({
            effectiveFrom: from,
            payload,
            note: note.trim() || null,
            scope,
          });
        toast.success(
          `Saved, from ${formatDay(from)}${scopes.length > 1 ? ` for ${scopes.length}` : ''}`,
        );
        onDone();
      } catch (err) {
        fail(err);
      }
    })();
  }

  /** Who this would change, before saving: every target is checked and the results merged. */
  async function showImpact() {
    if (problem) return setError(problem);
    setError(null);
    try {
      const all = await Promise.all(
        scopes.map((scope) => preview.mutateAsync({ effectiveFrom: from, payload, scope })),
      );
      const byUser = new Map(all.flatMap((r) => r.changed).map((c) => [c.userId, c]));
      setImpact({
        effectiveFrom: from,
        considered: all[0]?.considered ?? 0,
        changed: [...byUser.values()],
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not check who this changes.');
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {p.type === 'statutory.in' && (
        <StatutoryEditor value={payload as IndiaStatutoryDto} onChange={setPayload} sections={sections} />
      )}
      {p.type === 'probation' && (
        <ProbationEditor value={payload as ProbationPolicyDto} onChange={setPayload} />
      )}
      {p.type === 'payCycle' && (
        <PayCycleEditor value={payload as PayCyclePolicyDto} onChange={setPayload} />
      )}
      {p.type === 'weeklyOff' && (
        <WeeklyOffEditor value={payload as WeeklyOffPolicyDto} onChange={setPayload} />
      )}
      {p.type === 'attendance' && (
        <AttendanceEditor value={payload as AttendancePolicyDto} onChange={setPayload} />
      )}
      {p.type === 'leaveYear' && (
        <LeaveYearEditor value={payload as { startMonth: number }} onChange={setPayload} />
      )}
      {p.type === 'incomeTax' && (
        <IncomeTaxEditor value={payload as IncomeTaxPolicyDto} onChange={setPayload} />
      )}
      {p.type === 'leaveEntitlement' && (
        <EntitlementEditor value={payload as LeaveEntitlementPolicyDto} onChange={setPayload} />
      )}
      {p.type === 'overtime' && (
        <OvertimeEditor value={payload as OvertimePolicyDto} onChange={setPayload} />
      )}

      {impact && (
        <div className="bg-muted rounded-md p-3 text-sm" aria-live="polite">
          {impact.changed.length === 0 ? (
            <p>
              This changes nobody: everyone it reaches already has this value from{' '}
              {formatDay(impact.effectiveFrom)}.
            </p>
          ) : (
            <>
              <p className="font-medium">
                Changes {impact.changed.length} of {impact.considered} people from{' '}
                {formatDay(impact.effectiveFrom)}:
              </p>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-xs">
                {impact.changed.map((c) => (
                  <li key={c.userId}>
                    <span className="font-medium">{c.name}</span>
                    {c.designation && (
                      <span className="text-muted-foreground"> ({c.designation})</span>
                    )}
                    : {describePolicy(p.type, c.before)} → {describePolicy(p.type, c.after)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className="grid gap-3 border-t pt-4 sm:grid-cols-[12rem_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor={`${p.type}-from`} className="text-sm font-medium">
            Starts on
          </Label>
          <Input
            id={`${p.type}-from`}
            type="date"
            required
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${p.type}-note`} className="text-sm font-medium">
            Note (optional)
          </Label>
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
        <p className="bg-warning-soft text-warning rounded-md px-3 py-2 text-xs">
          This changes pay from the date above. Salaries already set keep their figures until their
          CTC is re-applied.
        </p>
      )}
      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => void showImpact()}
          disabled={preview.isPending || !from}
        >
          {preview.isPending ? 'Checking…' : 'Who does this change?'}
        </Button>
        <Button type="submit" disabled={save.isPending || !from}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        {!inline && (
          <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function clientProblem(type: HrPolicyType, payload: unknown): string | null {
  if (type === 'weeklyOff' && !(payload as WeeklyOffPolicyDto).rule)
    return 'Pick at least one day off.';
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
  hideLabel,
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
  /** The column header says what it is: keep the label for screen readers only. */
  hideLabel?: boolean;
}) {
  // Local text, so a half-typed "1." or an empty box is allowed; rows remount when slabs move.
  const [text, setText] = useState(() =>
    value === null || !Number.isFinite(value) ? '' : String(+(value * scale).toFixed(4)),
  );
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium'}>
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

function StatutoryEditor({
  value: v,
  onChange,
  sections,
}: {
  value: IndiaStatutoryDto;
  onChange: (v: IndiaStatutoryDto) => void;
  /** Only these blocks (by title) are shown, all open; every block when omitted. */
  sections?: string[] | undefined;
}) {
  const show = (title: string) => !sections || sections.includes(title);
  const [newState, setNewState] = useState('');
  const set = (fn: (d: IndiaStatutoryDto) => void) => {
    const d = structuredClone(v);
    fn(d);
    onChange(d);
  };
  const states = [
    'DEFAULT',
    ...Object.keys(v.pt)
      .filter((s) => s !== 'DEFAULT')
      .sort(),
  ];

  return (
    <div className="space-y-2">
      {show('EPF') && (
      <EditorSection
        title="EPF"
        summary={`${+(v.epf.employeeRate * 100).toFixed(2)}% + ${+(v.epf.employerRate * 100).toFixed(2)}%, up to ₹${v.epf.wageCeiling.toLocaleString('en-IN')}`}
        defaultOpen
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <NumberField
            id="epf-ee"
            label="Employee"
            suffix="%"
            scale={100}
            value={v.epf.employeeRate}
            onChange={(x) => set((d) => void (d.epf.employeeRate = num(x)))}
          />
          <NumberField
            id="epf-er"
            label="Employer"
            suffix="%"
            scale={100}
            value={v.epf.employerRate}
            onChange={(x) => set((d) => void (d.epf.employerRate = num(x)))}
          />
          <NumberField
            id="epf-eps"
            label="Of which EPS"
            suffix="%"
            scale={100}
            value={v.epf.epsRate}
            onChange={(x) => set((d) => void (d.epf.epsRate = num(x)))}
          />
          <NumberField
            id="epf-ceiling"
            label="Wage ceiling a month"
            prefix="₹"
            value={v.epf.wageCeiling}
            onChange={(x) => set((d) => void (d.epf.wageCeiling = num(x)))}
          />
        </div>
        <div className="flex items-center gap-2">
          <Switch
            id="epf-cap"
            checked={v.epf.capAtCeiling}
            onCheckedChange={(c) => set((d) => void (d.epf.capAtCeiling = c))}
          />
          <Label htmlFor="epf-cap" className="text-sm font-normal">
            Work EPF out on the ceiling at most (off: on the full Basic + DA)
          </Label>
        </div>
      </EditorSection>
      )}

      {show('ESI') && (
      <EditorSection
        defaultOpen={!!sections}
        title="ESI"
        summary={`${+(v.esi.employeeRate * 100).toFixed(2)}% + ${+(v.esi.employerRate * 100).toFixed(2)}%, gross up to ₹${v.esi.wageCeiling.toLocaleString('en-IN')}`}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField
            id="esi-ee"
            label="Employee"
            suffix="%"
            scale={100}
            value={v.esi.employeeRate}
            onChange={(x) => set((d) => void (d.esi.employeeRate = num(x)))}
          />
          <NumberField
            id="esi-er"
            label="Employer"
            suffix="%"
            scale={100}
            value={v.esi.employerRate}
            onChange={(x) => set((d) => void (d.esi.employerRate = num(x)))}
          />
          <NumberField
            id="esi-ceiling"
            label="Covered up to (monthly gross)"
            prefix="₹"
            value={v.esi.wageCeiling}
            onChange={(x) => set((d) => void (d.esi.wageCeiling = num(x)))}
          />
        </div>
        <p className="text-muted-foreground text-xs">
          Payroll warns, and never blocks, when a covered employee has no ESI number.
        </p>
      </EditorSection>
      )}

      {show('Professional tax') && (
      <EditorSection
        defaultOpen={!!sections}
        title="Professional tax"
        summary={`${Object.keys(v.pt).length} ${Object.keys(v.pt).length === 1 ? 'list' : 'lists'} of bands`}
      >
        <p className="text-muted-foreground text-xs">
          By band of monthly gross. Below the first band, no tax. Each band starts right after the
          one before; the last has no upper end. An employee pays by their work state; states
          without their own bands use the default.
        </p>
        {states.map((state) => (
          <PtSlabsEditor
            key={state}
            state={state}
            slabs={v.pt[state]!.slabs}
            onChange={(slabs) => set((d) => void (d.pt[state] = { ...d.pt[state]!, slabs }))}
            onRemoveState={
              state === 'DEFAULT' ? undefined : () => set((d) => void delete d.pt[state])
            }
          />
        ))}
        <div className="flex items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="pt-new-state" className="text-xs">
              Bands for a state
            </Label>
            <StatePicker
              id="pt-new-state"
              className="w-56"
              value={newState}
              exclude={Object.keys(v.pt)}
              onChange={setNewState}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!newState || newState in v.pt}
            onClick={() => {
              set(
                (d) =>
                  void (d.pt[newState] = { slabs: structuredClone(d.pt['DEFAULT']?.slabs ?? []) }),
              );
              setNewState('');
            }}
          >
            <Plus /> Add state
          </Button>
        </div>
      </EditorSection>
      )}

      {show('Labour Welfare Fund') && (
      <EditorSection
        defaultOpen={!!sections}
        title="Labour Welfare Fund"
        summary={Object.keys(v.lwf ?? {}).join(', ') || 'None'}
      >
        <p className="text-muted-foreground text-xs">
          Fixed amounts by work state, taken only in the listed months. Add the LWF components to a
          salary template to use it.
        </p>
        {Object.entries(v.lwf ?? {}).map(([state, rule]) => (
          <div key={state} className="grid grid-cols-[4rem_1fr_1fr_1.5fr_auto] items-end gap-2">
            <p className="pb-2 font-mono text-sm">{state}</p>
            <NumberField
              id={`lwf-${state}-ee`}
              label="Employee"
              prefix="₹"
              value={rule.employee}
              onChange={(x) => set((d) => void (d.lwf![state]!.employee = num(x)))}
            />
            <NumberField
              id={`lwf-${state}-er`}
              label="Employer"
              prefix="₹"
              value={rule.employer}
              onChange={(x) => set((d) => void (d.lwf![state]!.employer = num(x)))}
            />
            <div className="space-y-1.5">
              <Label htmlFor={`lwf-${state}-m`} className="text-xs">
                Months (1–12)
              </Label>
              <Input
                id={`lwf-${state}-m`}
                defaultValue={rule.months.join(', ')}
                onChange={(e) =>
                  set(
                    (d) =>
                      void (d.lwf![state]!.months = e.target.value
                        .split(/[\s,]+/)
                        .map(Number)
                        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 12)),
                  )
                }
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${state}`}
              onClick={() => set((d) => void delete d.lwf![state])}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <LwfAdd
          onAdd={(state) =>
            set(
              (d) =>
                void (d.lwf = {
                  ...(d.lwf ?? {}),
                  [state]: { employee: 0, employer: 0, months: [6, 12] },
                }),
            )
          }
          taken={Object.keys(v.lwf ?? {})}
        />
      </EditorSection>
      )}

      {show('Gratuity') && (
      <EditorSection
        defaultOpen={!!sections}
        title="Gratuity"
        summary={`Up to ₹${(v.gratuityCap ?? 2000000).toLocaleString('en-IN')}`}
      >
        <div className="max-w-xs">
          <NumberField
            id="gratuity-cap"
            label="Most paid to one person"
            prefix="₹"
            value={v.gratuityCap ?? 2000000}
            onChange={(x) => set((d) => void (d.gratuityCap = num(x)))}
          />
        </div>
        <p className="text-muted-foreground text-xs">
          15 days&apos; wages (Basic + DA ÷ 26) per year of service, after 5 years; paid in the
          final settlement.
        </p>
      </EditorSection>
      )}

      {show('Code on Wages') && (
      <EditorSection
        defaultOpen={!!sections}
        title="Code on Wages"
        summary={`Basic + DA at least ${+(v.minWageShare * 100).toFixed(2)}% of gross`}
      >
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
      </EditorSection>
      )}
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
  const edit = (i: number, patch: Partial<(typeof slabs)[number]>) =>
    onChange(slabs.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">
          {state === 'DEFAULT' ? 'All states (default)' : stateLabel(state)}
        </p>
        {onRemoveState && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemoveState}>
            <X /> Remove {state}
          </Button>
        )}
      </div>
      <div className="text-muted-foreground grid grid-cols-[1fr_1fr_1fr_2.25rem] gap-2 text-xs font-medium">
        <span>Monthly gross from</span>
        <span>to</span>
        <span>Tax a month</span>
      </div>
      {slabs.map((s, i) => (
        <div
          key={`${i}/${slabs.length}`}
          className="grid grid-cols-[1fr_1fr_1fr_2.25rem] items-center gap-2"
        >
          <NumberField
            id={`pt-${state}-${i}-from`}
            label={i === 0 ? 'Monthly gross from' : 'From'}
            hideLabel
            prefix="₹"
            value={s.from}
            onChange={(x) => edit(i, { from: num(x) })}
          />
          {i === slabs.length - 1 ? (
            <p className="text-muted-foreground flex h-9 items-center text-sm">and above</p>
          ) : (
            <NumberField
              id={`pt-${state}-${i}-to`}
              label="To"
              hideLabel
              prefix="₹"
              value={s.to}
              onChange={(x) => edit(i, { to: num(x) })}
            />
          )}
          <NumberField
            id={`pt-${state}-${i}-amount`}
            label="Tax a month"
            hideLabel
            prefix="₹"
            value={s.amount}
            onChange={(x) => edit(i, { amount: num(x) })}
          />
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

function ProbationEditor({
  value: v,
  onChange,
}: {
  value: ProbationPolicyDto;
  onChange: (v: ProbationPolicyDto) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <NumberField
        id="prob-months"
        label="Probation (months, 0 = none)"
        value={v.months}
        onChange={(x) => onChange({ ...v, months: num(x) })}
      />
      <NumberField
        id="prob-notice"
        label="Notice on probation (days)"
        value={v.noticeDaysOnProbation}
        onChange={(x) => onChange({ ...v, noticeDaysOnProbation: num(x) })}
      />
      <NumberField
        id="prob-notice-c"
        label="Notice after confirmation (days)"
        value={v.noticeDaysConfirmed}
        onChange={(x) => onChange({ ...v, noticeDaysConfirmed: num(x) })}
      />
    </div>
  );
}

function PayCycleEditor({
  value: v,
  onChange,
}: {
  value: PayCyclePolicyDto;
  onChange: (v: PayCyclePolicyDto) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
      <div className="space-y-1.5">
        <Label htmlFor="pay-basis" className="text-xs">
          A day&apos;s pay is the monthly salary divided by
        </Label>
        <Select
          value={v.prorationBasis}
          onValueChange={(x) =>
            onChange({ ...v, prorationBasis: x as PayCyclePolicyDto['prorationBasis'] })
          }
        >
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
      <NumberField
        id="pay-day"
        label="Paid on day (of next month)"
        value={v.payDay}
        onChange={(x) => onChange({ ...v, payDay: num(x) })}
      />
    </div>
  );
}

const DAY_LABEL: Record<WeekdayCode, string> = {
  SUN: 'Sunday',
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};
const NTH = ['1st', '2nd', '3rd', '4th', '5th'];

/** Pick days off: each weekday is never, every week, or only some weeks of the month. */
function WeeklyOffEditor({
  value,
  onChange,
}: {
  value: WeeklyOffPolicyDto;
  onChange: (v: WeeklyOffPolicyDto) => void;
}) {
  const pick = parseOffRule(value.rule);
  const set = (day: WeekdayCode, weeks: number[] | undefined) => {
    const next = { ...pick };
    if (weeks === undefined) delete next[day];
    else next[day] = weeks;
    onChange({ rule: offRuleText(next) });
  };
  return (
    <div className="space-y-2">
      {WEEKDAY_CODES.map((day) => {
        const weeks = pick[day];
        const mode = weeks === undefined ? 'NEVER' : weeks.length === 0 ? 'EVERY' : 'SOME';
        return (
          <div key={day} className="flex flex-wrap items-center gap-3">
            <span className="w-24 text-sm">{DAY_LABEL[day]}</span>
            <Select
              value={mode}
              onValueChange={(m) =>
                set(day, m === 'NEVER' ? undefined : m === 'EVERY' ? [] : [1, 3])
              }
            >
              <SelectTrigger aria-label={`${DAY_LABEL[day]} off`} className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NEVER">Working day</SelectItem>
                <SelectItem value="EVERY">Off every week</SelectItem>
                <SelectItem value="SOME">Off some weeks</SelectItem>
              </SelectContent>
            </Select>
            {mode === 'SOME' && (
              <div className="flex gap-2" role="group" aria-label={`Which ${DAY_LABEL[day]}s`}>
                {NTH.map((label, i) => {
                  const n = i + 1;
                  const on = weeks!.includes(n);
                  return (
                    <label key={n} className="flex items-center gap-1 text-sm">
                      <Switch
                        checked={on}
                        onCheckedChange={(c) => {
                          const next = c ? [...weeks!, n] : weeks!.filter((w) => w !== n);
                          set(day, next.length ? next : undefined);
                        }}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      <p className="text-muted-foreground text-xs">
        Reads as: {value.rule ? describePolicy('weeklyOff', value) : 'no days off'}. Roles and
        people with their own weekly off keep it.
      </p>
    </div>
  );
}

function AttendanceEditor({
  value: v,
  onChange,
}: {
  value: AttendancePolicyDto;
  onChange: (v: AttendancePolicyDto) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="att-name" className="text-xs">
            Shift name
          </Label>
          <Input id="att-name" maxLength={40} value={v.name ?? ''} onChange={(e) => onChange({ ...v, name: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="att-end" className="text-xs">
            Day ends at (optional)
          </Label>
          <Input
            id="att-end"
            type="time"
            value={v.shiftEnd ?? ''}
            onChange={(e) => onChange({ ...v, shiftEnd: e.target.value || null })}
          />
        </div>
        <NumberField
          id="att-break"
          label="Break (minutes)"
          value={v.breakMinutes ?? 0}
          onChange={(x) => onChange({ ...v, breakMinutes: num(x) })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="att-start" className="text-xs">
            Day starts at
          </Label>
          <Input
            id="att-start"
            type="time"
            value={v.shiftStart}
            onChange={(e) => onChange({ ...v, shiftStart: e.target.value })}
          />
        </div>
        <NumberField
          id="att-grace"
          label="Grace (minutes)"
          value={v.graceMinutes}
          onChange={(x) => onChange({ ...v, graceMinutes: num(x) })}
        />
        <NumberField
          id="att-late"
          label="Late marks for a half day (0 = none)"
          value={v.lateMarksPerHalfDay}
          onChange={(x) => onChange({ ...v, lateMarksPerHalfDay: num(x) })}
        />
        <NumberField
          id="att-full"
          label="Hours for a full day (0 = any check-in)"
          value={v.fullDayHours}
          onChange={(x) => onChange({ ...v, fullDayHours: num(x) })}
        />
        <NumberField
          id="att-half"
          label="Hours for a half day (0 = any)"
          value={v.halfDayHours}
          onChange={(x) => onChange({ ...v, halfDayHours: num(x) })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="att-miss" className="text-xs">
            No check-out counts as
          </Label>
          <Select
            value={v.missingCheckout}
            onValueChange={(m) =>
              onChange({ ...v, missingCheckout: m as AttendancePolicyDto['missingCheckout'] })
            }
          >
            <SelectTrigger id="att-miss">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="FULL">A full day</SelectItem>
              <SelectItem value="HALF">A half day</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <Switch
          id="att-shift-hours"
          checked={v.useShiftHours ?? false}
          onCheckedChange={(on) => onChange({ ...v, useShiftHours: on })}
        />
        <Label htmlFor="att-shift-hours" className="space-y-0.5 text-sm font-normal">
          <span className="block font-medium">Use shift hours</span>
          <span className="text-muted-foreground block text-xs">
            A full day is the shift length without the break, a half day is half of it (or the hours above), the break is not counted
            as work, and leaving before the end time is marked. Needs the end time.
          </span>
        </Label>
      </div>
      <p className="text-muted-foreground text-xs">
        Reads as: {describePolicy('attendance', v)}. A change applies from the first month that
        starts on or after its date.
      </p>
    </div>
  );
}

function LeaveYearEditor({
  value,
  onChange,
}: {
  value: { startMonth: number };
  onChange: (v: { startMonth: number }) => void;
}) {
  return (
    <div className="max-w-xs space-y-1.5">
      <Label htmlFor="leave-year" className="text-xs">
        The leave year runs
      </Label>
      <Select
        value={String(value.startMonth)}
        onValueChange={(m) => onChange({ startMonth: Number(m) })}
      >
        <SelectTrigger id="leave-year">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">January to December</SelectItem>
          <SelectItem value="4">April to March</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function LwfAdd({ onAdd, taken }: { onAdd: (state: string) => void; taken: string[] }) {
  const [state, setState] = useState('');
  return (
    <div className="flex items-end gap-2">
      <div className="space-y-1.5">
        <Label htmlFor="lwf-new" className="text-xs">
          State
        </Label>
        <StatePicker
          id="lwf-new"
          className="w-56"
          value={state}
          exclude={taken}
          onChange={setState}
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={!state || taken.includes(state)}
        onClick={() => {
          onAdd(state);
          setState('');
        }}
      >
        <Plus /> Add state
      </Button>
    </div>
  );
}

function IncomeTaxEditor({
  value: v,
  onChange,
}: {
  value: IncomeTaxPolicyDto;
  onChange: (v: IncomeTaxPolicyDto) => void;
}) {
  const slab = (i: number, patch: Partial<IncomeTaxPolicyDto['slabs'][number]>) =>
    onChange({ ...v, slabs: v.slabs.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <div className="space-y-2">
      <EditorSection title="Basics" summary={v.enabled ? 'TDS on' : 'TDS off'} defaultOpen>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch checked={v.enabled} onCheckedChange={(c) => onChange({ ...v, enabled: c })} />{' '}
          Take TDS from salaried staff
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField
            id="it-sd"
            label="Standard deduction"
            prefix="₹"
            value={v.standardDeduction}
            onChange={(x) => onChange({ ...v, standardDeduction: num(x) })}
          />
          <NumberField
            id="it-rebate"
            label="No tax on taxable income up to"
            prefix="₹"
            value={v.rebateLimit}
            onChange={(x) => onChange({ ...v, rebateLimit: num(x) })}
          />
          <NumberField
            id="it-cess"
            label="Cess"
            suffix="%"
            scale={100}
            value={v.cess}
            onChange={(x) => onChange({ ...v, cess: num(x) })}
          />
        </div>
      </EditorSection>
      <EditorSection
        title="Tax slabs"
        summary={`${v.slabs.length} slabs, yearly taxable income`}
        defaultOpen
      >
        <div className="text-muted-foreground grid grid-cols-[1fr_8rem_2.25rem] gap-2 text-xs font-medium">
          <span>Income above (₹ a year)</span>
          <span>Tax rate</span>
        </div>
        {v.slabs.map((s, i) => (
          <div
            key={`${i}/${v.slabs.length}`}
            className="grid grid-cols-[1fr_8rem_2.25rem] items-center gap-2"
          >
            <NumberField
              id={`it-from-${i}`}
              label={i === 0 ? 'From' : 'Above'}
              hideLabel
              prefix="₹"
              value={s.from}
              onChange={(x) => slab(i, { from: num(x) })}
            />
            <NumberField
              id={`it-rate-${i}`}
              label="Rate"
              hideLabel
              suffix="%"
              scale={100}
              value={s.rate}
              onChange={(x) => slab(i, { rate: num(x) })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove slab ${i + 1}`}
              disabled={v.slabs.length === 1}
              onClick={() => onChange({ ...v, slabs: v.slabs.filter((_, j) => j !== i) })}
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
            onChange({
              ...v,
              slabs: [
                ...v.slabs,
                {
                  from: (v.slabs.at(-1)?.from ?? 0) + 400000,
                  rate: Math.min(1, (v.slabs.at(-1)?.rate ?? 0) + 0.05),
                },
              ],
            })
          }
        >
          <Plus /> Add slab
        </Button>
      </EditorSection>
      <p className="text-muted-foreground text-xs">
        Each month: the year’s tax on the projected salary, less TDS already taken, spread over the
        months left (April–March). Gratuity and leave paid out on leaving are not taxed. Defaults
        follow the new regime as of FY 2025-26; check them against each year’s budget.
      </p>
    </div>
  );
}

type EntOverride = LeaveEntitlementPolicyDto['overrides'][number];

/** Change what a leave type gives, for the people this rule reaches: one row per leave type. */
function EntitlementEditor({
  value: v,
  onChange,
}: {
  value: LeaveEntitlementPolicyDto;
  onChange: (v: LeaveEntitlementPolicyDto) => void;
}) {
  const types = useLeaveTypes();
  const taken = new Set(v.overrides.map((o) => o.typeCode));
  const free = (types.data ?? []).filter((t) => t.active && !taken.has(t.code));
  const set = (i: number, patch: Partial<EntOverride>) =>
    onChange({ overrides: v.overrides.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const clear = (i: number, key: keyof EntOverride) =>
    onChange({
      overrides: v.overrides.map((o, j) => {
        if (j !== i) return o;
        const next: EntOverride = { ...o };
        delete next[key];
        return next;
      }),
    });
  const base = (code: string) => types.data?.find((t) => t.code === code);

  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-xs">
        Only leave types listed here differ; the rest keep the leave type&apos;s own numbers. Leave
        a box empty to keep the leave type&apos;s value.
      </p>
      {v.overrides.length === 0 && <p className="text-sm">No changes yet.</p>}
      {v.overrides.map((o, i) => {
        const t = base(o.typeCode);
        return (
          <div key={o.typeCode} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {t?.name ?? o.typeCode}{' '}
                <span className="text-muted-foreground font-mono text-xs">{o.typeCode}</span>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${o.typeCode}`}
                onClick={() => onChange({ overrides: v.overrides.filter((_, j) => j !== i) })}
              >
                <Trash2 />
              </Button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={o.eligible !== false}
                onCheckedChange={(c) => (c ? clear(i, 'eligible') : set(i, { eligible: false }))}
              />{' '}
              Part of their leave
            </label>
            {o.eligible !== false && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <OptionalNumber
                    id={`ent-${o.typeCode}-days`}
                    label={`Days a ${t?.accrual === 'MONTHLY' ? 'month' : 'year'} (type: ${t?.accrualDays ?? '—'})`}
                    value={o.accrualDays}
                    onChange={(x) =>
                      x === undefined ? clear(i, 'accrualDays') : set(i, { accrualDays: x })
                    }
                  />
                  <OptionalNumber
                    id={`ent-${o.typeCode}-carry`}
                    label={`Carries over (type: ${t?.carryForwardMax === null ? 'all' : (t?.carryForwardMax ?? '—')})`}
                    value={o.carryForwardMax === null ? undefined : o.carryForwardMax}
                    onChange={(x) =>
                      x === undefined ? clear(i, 'carryForwardMax') : set(i, { carryForwardMax: x })
                    }
                  />
                  <label className="flex items-end gap-2 pb-2 text-sm">
                    <Switch
                      checked={o.carryForwardMax === null}
                      onCheckedChange={(c) =>
                        c ? set(i, { carryForwardMax: null }) : clear(i, 'carryForwardMax')
                      }
                    />{' '}
                    All carries over
                  </label>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium">
                    Extra days with years of service (the highest reached applies)
                  </p>
                  {(o.tenureBonus ?? []).map((b, k) => (
                    <div key={k} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                      <NumberField
                        id={`ent-${o.typeCode}-y${k}`}
                        label="After years"
                        value={b.afterYears}
                        onChange={(x) =>
                          set(i, {
                            tenureBonus: (o.tenureBonus ?? []).map((t2, m) =>
                              m === k ? { ...t2, afterYears: num(x) } : t2,
                            ),
                          })
                        }
                      />
                      <NumberField
                        id={`ent-${o.typeCode}-e${k}`}
                        label="Extra days"
                        value={b.extraDays}
                        onChange={(x) =>
                          set(i, {
                            tenureBonus: (o.tenureBonus ?? []).map((t2, m) =>
                              m === k ? { ...t2, extraDays: num(x) } : t2,
                            ),
                          })
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remove row"
                        onClick={() =>
                          set(i, { tenureBonus: (o.tenureBonus ?? []).filter((_, m) => m !== k) })
                        }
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
                      set(i, {
                        tenureBonus: [
                          ...(o.tenureBonus ?? []),
                          {
                            afterYears: (o.tenureBonus?.at(-1)?.afterYears ?? 0) + 2,
                            extraDays: 1,
                          },
                        ],
                      })
                    }
                  >
                    <Plus /> Add a row
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {free.length > 0 && (
        <div className="flex items-center gap-2">
          <Select
            value=""
            onValueChange={(code) => onChange({ overrides: [...v.overrides, { typeCode: code }] })}
          >
            <SelectTrigger aria-label="Add a leave type" className="w-64">
              <SelectValue placeholder="Change a leave type…" />
            </SelectTrigger>
            <SelectContent>
              {free.map((t) => (
                <SelectItem key={t.code} value={t.code}>
                  {t.name} ({t.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

/** A number that may be left empty (= not changed). */
function OptionalNumber({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        inputMode="decimal"
        className="tabular"
        value={text}
        placeholder="as the type"
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim();
          onChange(t === '' ? undefined : Number(t));
        }}
      />
    </div>
  );
}

const OT_PRESETS: Array<{ label: string; patch: Partial<OvertimePolicyDto> }> = [
  {
    label: 'Office: 1.5×',
    patch: { mode: 'PAY', multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 } },
  },
  {
    label: 'Factory: 2×',
    patch: { mode: 'PAY', multipliers: { WORKING_DAY: 2, WEEKLY_OFF: 2, HOLIDAY: 2 } },
  },
];

/** Overtime: paid or not, after how many hours, at what rate, with limits that warn. */
function OvertimeEditor({
  value: v,
  onChange,
}: {
  value: OvertimePolicyDto;
  onChange: (v: OvertimePolicyDto) => void;
}) {
  const hours = (m: number) => String(+(m / 60).toFixed(2));
  const setCap = (k: keyof OvertimePolicyDto['caps'], text: string) => {
    const t = text.trim();
    const n = t === '' ? null : Math.round(Number(t) * 60);
    onChange({ ...v, caps: { ...v.caps, [k]: n !== null && Number.isFinite(n) ? n : null } });
  };
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Switch
          checked={v.mode === 'PAY'}
          onCheckedChange={(c) => onChange({ ...v, mode: c ? 'PAY' : 'OFF' })}
        />{' '}
        Pay overtime
      </label>
      {v.mode === 'PAY' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">Start from:</span>
            {OT_PRESETS.map((pr) => (
              <Button
                key={pr.label}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onChange({ ...v, ...pr.patch })}
              >
                {pr.label}
              </Button>
            ))}
            <span className="text-muted-foreground text-xs">
              Check your state&apos;s rules; the Factories Act asks for double the ordinary rate
              beyond 9 hours a day or 48 a week.
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <NumberField
              id="ot-std"
              label="Standard day (hours)"
              value={v.standardMinutes / 60}
              onChange={(x) => onChange({ ...v, standardMinutes: Math.round(num(x) * 60) })}
            />
            <NumberField
              id="ot-min"
              label="Ignore a day under (minutes)"
              value={v.minMinutesToCount}
              onChange={(x) => onChange({ ...v, minMinutesToCount: num(x) })}
            />
            <div className="space-y-1.5">
              <Label htmlFor="ot-round" className="text-xs">
                Round each day down to
              </Label>
              <Select
                value={String(v.roundTo)}
                onValueChange={(r) =>
                  onChange({ ...v, roundTo: Number(r) as OvertimePolicyDto['roundTo'] })
                }
              >
                <SelectTrigger id="ot-round">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[0, 5, 10, 15, 30].map((r) => (
                    <SelectItem key={r} value={String(r)}>
                      {r === 0 ? 'Not rounded' : `${r} minutes`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Times the hourly rate</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <NumberField
                id="ot-m-w"
                label="Working day"
                suffix="×"
                value={v.multipliers.WORKING_DAY}
                onChange={(x) =>
                  onChange({ ...v, multipliers: { ...v.multipliers, WORKING_DAY: num(x) } })
                }
              />
              <NumberField
                id="ot-m-o"
                label="Weekly off"
                suffix="×"
                value={v.multipliers.WEEKLY_OFF}
                onChange={(x) =>
                  onChange({ ...v, multipliers: { ...v.multipliers, WEEKLY_OFF: num(x) } })
                }
              />
              <NumberField
                id="ot-m-h"
                label="Holiday"
                suffix="×"
                value={v.multipliers.HOLIDAY}
                onChange={(x) =>
                  onChange({ ...v, multipliers: { ...v.multipliers, HOLIDAY: num(x) } })
                }
              />
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Hourly rate</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ot-base" className="text-xs">
                  Worked out from
                </Label>
                <Select
                  value={v.rateBase}
                  onValueChange={(b) =>
                    onChange({ ...v, rateBase: b as OvertimePolicyDto['rateBase'] })
                  }
                >
                  <SelectTrigger id="ot-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GROSS">Full gross salary</SelectItem>
                    <SelectItem value="WAGES">Basic + DA only</SelectItem>
                    <SelectItem value="FIXED">A fixed amount an hour</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {v.rateBase === 'FIXED' ? (
                <NumberField
                  id="ot-fixed"
                  label="Rupees an hour"
                  prefix="₹"
                  value={v.fixedPerHour}
                  onChange={(x) => onChange({ ...v, fixedPerHour: num(x) })}
                />
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="ot-div" className="text-xs">
                    Divided by
                  </Label>
                  <Select
                    value={String(v.divisorDays)}
                    onValueChange={(d) =>
                      onChange({
                        ...v,
                        divisorDays: (d === 'WORKING'
                          ? 'WORKING'
                          : Number(d)) as OvertimePolicyDto['divisorDays'],
                      })
                    }
                  >
                    <SelectTrigger id="ot-div">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="WORKING">The month&apos;s working days</SelectItem>
                      <SelectItem value="26">26 days</SelectItem>
                      <SelectItem value="30">30 days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              Hourly rate = monthly pay ÷ days ÷ the standard day&apos;s hours, then the multiplier
              above.
            </p>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Limits (hours; empty = none)</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <OptionalNumber
                id="ot-cap-d"
                label="A day"
                value={v.caps.dayMinutes === null ? undefined : v.caps.dayMinutes / 60}
                onChange={(x) => setCap('dayMinutes', x === undefined ? '' : String(x))}
              />
              <OptionalNumber
                id="ot-cap-w"
                label="A week"
                value={v.caps.weekMinutes === null ? undefined : v.caps.weekMinutes / 60}
                onChange={(x) => setCap('weekMinutes', x === undefined ? '' : String(x))}
              />
              <OptionalNumber
                id="ot-cap-m"
                label="A month"
                value={v.caps.monthMinutes === null ? undefined : v.caps.monthMinutes / 60}
                onChange={(x) => setCap('monthMinutes', x === undefined ? '' : String(x))}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              Going over a limit shows a warning in payroll; it never stops the pay.
            </p>
          </fieldset>
        </>
      )}
      <p className="text-muted-foreground text-xs">
        Hours come from check-in and check-out: beyond the standard day on a working day, every hour
        on a weekly off or holiday. HR can still add overtime for anyone in the draft payroll; where
        it is off for them that needs a reason and shows a warning. ({hours(v.standardMinutes)}h
        standard day.)
      </p>
    </div>
  );
}
