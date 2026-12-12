'use client';

import { CalendarClock, ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  stateLabel,
  PRORATION_BASES,
  SIMPLE_POLICY_BASE_DATE,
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
import { useStaffOptions } from '@/lib/api/hr';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import {
  describePolicy,
  policyFacts,
  SETTINGS_GROUPS,
  masterGroup,
  headerRule,
  monthLabel,
  nextMonthStarts,
  upcomingRule,
  type SettingsGroup,
  type SettingsItem,
  SETTINGS_ITEMS,
  masterSection,
  nextSlab,
  OVERTIME_GRACES,
  OVERTIME_STEPS,
  overtimeExample,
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
import { RolesPanel } from './roles/roles-panel';
import { DepartmentsPanel } from './departments/departments-panel';
import { EntitlementTable } from './leave/entitlement-table';
import { ScopedRules } from './rules/scoped-rules';

/**
 * HR Settings: rules that differ per company. Plain company values (probation, shifts, weekly days
 * off, overtime) are one always-in-force form; the rest still start on a date and hold until the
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
  if (!current) return listed && listed.layout !== 'tabs' ? <GroupPage group={listed} /> : <MastersHub />;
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
          {group.layout !== 'tabs' ? (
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
          description={headerRule(group, item)}
        />
        {group.layout === 'cards' && (
          <button
            type="button"
            className="text-primary mt-2 inline-flex items-center gap-1 text-sm"
            onClick={() => router.replace(`/hr/masters?group=${group.slug}`, { scroll: false })}
          >
            <ChevronLeft className="size-4" aria-hidden /> Back to {group.label}
          </button>
        )}
      </div>
      {group.items.length > 1 && group.layout !== 'cards' && (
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
          {current === 'departments' && <DepartmentsPanel canEdit={canEdit} />}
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
            ) : policy && item.policy === 'probation' ? (
              <ProbationForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'attendance' ? (
              <ShiftsForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'weeklyOff' ? (
              <WeeklyOffForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'overtime' ? (
              <OvertimeForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'statutory.in' ? (
              <StatutoryForm key={item.id} policy={policy} canEdit={canEdit} item={item} />
            ) : policy && item.policy === 'incomeTax' ? (
              <IncomeTaxForm key={policy.type} policy={policy} canEdit={canEdit} item={item} />
            ) : policy && item.policy === 'payCycle' ? (
              <PayCycleForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'leaveYear' ? (
              <LeaveYearForm key={policy.type} policy={policy} canEdit={canEdit} />
            ) : policy && item.policy === 'leaveEntitlement' ? (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">{policy.label}</h2>
                  <p className="text-muted-foreground max-w-prose text-sm">
                    Days a year for each role. Click a number to change it; faint numbers follow the company.
                  </p>
                </div>
                <EntitlementTable policy={policy} canEdit={canEdit} />
              </section>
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
        description="Set up your company once, before onboarding employees."
      />
      <Panel>
        {SETTINGS_GROUPS.map((g) => (
          <ListRow
            key={g.slug}
            title={g.label}
            sub={`${g.description} ${g.items.map((i) => i.label).join(' · ')}`}
            onClick={() => router.push(g.layout !== 'tabs' ? `/hr/masters?group=${g.slug}` : `/hr/masters?section=${g.items[0]!.id}`)}
          />
        ))}
      </Panel>
    </PageBody>
  );
}

/** A category that is a list of screens (rows) or a landing page of cards: each item, never auto-opened. */
function GroupPage({ group }: { group: SettingsGroup }) {
  const router = useRouter();
  const open = (id: string) => router.push(`/hr/masters?section=${id}`);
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
      {group.layout === 'cards' ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {group.items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => open(i.id)}
                className="bg-card hover:bg-accent/40 focus-visible:ring-ring flex h-full w-full items-start justify-between gap-3 rounded-[10px] border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <span className="space-y-1">
                  <span className="block text-sm font-semibold">{i.label}</span>
                  <span className="text-muted-foreground block text-sm">{i.description}</span>
                </span>
                <ChevronRight className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Panel>
          {group.items.map((i) => (
            <ListRow key={i.id} title={i.label} sub={i.description} onClick={() => open(i.id)} />
          ))}
        </Panel>
      )}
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
          exclude={p.type === 'leaveEntitlement' ? ['ROLE'] : []}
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
      {p.type === 'payCycle' && (
        <PayCycleEditor value={payload as PayCyclePolicyDto} onChange={setPayload} />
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
          Fixed amounts by work state, taken each time it falls due. How often and in which months
          differs by state: confirm with your CA. Add the LWF components to a salary template to
          use it.
        </p>
        {Object.entries(v.lwf ?? {}).map(([state, rule]) => (
          <div key={state} className="grid grid-cols-[4rem_1fr_1fr_2fr_auto] items-end gap-2">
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
            <LwfMonths
              id={`lwf-${state}-m`}
              months={rule.months}
              onChange={(m) => set((d) => void (d.lwf![state]!.months = m))}
            />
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

/**
 * A plain company policy form: no reason, no scope table, no history. By default one value that is
 * always in force (saved under a fixed start date, so each save overwrites it); with `fromMonth`
 * the change starts from a picked month, so earlier months keep the old rule. Save stays disabled
 * until the value is valid and different from what is saved. `normalize` keeps only the fields the
 * form edits, so a stored value with leftover fields compares and saves cleanly.
 */
function SimplePolicyForm<T extends object>({
  policy: p,
  canEdit,
  normalize,
  problem,
  children,
  fromMonth = false,
  title,
  description,
}: {
  /** Heading and line under it; the policy's own when omitted (one policy can feed several screens). */
  title?: string;
  description?: string;
  policy: HrPolicyDto;
  canEdit: boolean;
  /** Shifts and weekly days off: the change starts from a month picked here (next month or later). */
  fromMonth?: boolean;
  normalize: (payload: unknown) => T;
  /** What is wrong with the value, or null. */
  problem: (value: T) => string | null;
  children: (value: T, set: (next: T) => void) => ReactNode;
}) {
  const save = useSaveHrPolicy(p.type);
  const cancel = useDeleteHrPolicyVersion(p.type);
  const staff = useStaffOptions();
  const today = businessDate();
  const months = nextMonthStarts(today);
  const upcoming = fromMonth ? upcomingRule(p, today) : null;
  // The very first save has no earlier rule to protect: it becomes the starting rule.
  const first = fromMonth && !p.currentVersion && !upcoming;
  const saved = normalize(upcoming ? upcoming.payload : p.currentVersion ? p.currentVersion.payload : p.default);
  const [value, setValue] = useState<T>(saved);
  const [month, setMonth] = useState<string>(upcoming?.effectiveFrom ?? months[0]!);
  const [error, setError] = useState<string | null>(null);
  const wrong = problem(value);
  // NaN and empty boxes (null) must not look equal to a saved number.
  const text = (v: T) => JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isFinite(x) ? 'NaN' : x));
  const changed = text(value) !== text(saved) || (!!upcoming && month !== upcoming.effectiveFrom);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (wrong || !changed) return;
    setError(null);
    const effectiveFrom = fromMonth && !first ? month : SIMPLE_POLICY_BASE_DATE;
    try {
      // One upcoming rule at a time: moving it to another month replaces it.
      if (upcoming && upcoming.effectiveFrom !== effectiveFrom)
        await cancel.mutateAsync({ effectiveFrom: upcoming.effectiveFrom, scope: upcoming.scope });
      await save.mutateAsync({ effectiveFrom, payload: value, note: null });
      toast.success('Saved');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  }

  return (
    <section className="space-y-4" aria-labelledby={`policy-${p.type}`}>
      <div className="space-y-1">
        <h2 id={`policy-${p.type}`} className="text-lg font-semibold">
          {title ?? p.label}
        </h2>
        <p className="text-muted-foreground max-w-prose text-sm">{description ?? p.description}</p>
      </div>
      <form onSubmit={submit} className="bg-card space-y-4 rounded-[10px] border p-[18px]">
        {fromMonth && !first && (
          <div className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Now in force: </span>
              {describePolicy(p.type, p.current)}
            </p>
            {upcoming && (
              <p className="flex flex-wrap items-center gap-2">
                <span>
                  <span className="text-muted-foreground">From {monthLabel(upcoming.effectiveFrom)}: </span>
                  {describePolicy(p.type, upcoming.payload)}
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={cancel.isPending}
                    onClick={() =>
                      cancel.mutate(
                        { effectiveFrom: upcoming.effectiveFrom, scope: upcoming.scope },
                        {
                          onSuccess: () => {
                            toast.success('Upcoming change cancelled');
                            setValue(normalize(p.currentVersion ? p.currentVersion.payload : p.default));
                          },
                          onError: (err) =>
                            setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'),
                        },
                      )
                    }
                  >
                    Cancel
                  </Button>
                )}
              </p>
            )}
          </div>
        )}
        {children(value, setValue)}
        {fromMonth && !first && (
          <div className="space-y-1.5">
            <Label htmlFor={`from-${p.type}`} className="text-xs">
              Starts from
            </Label>
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger id={`from-${p.type}`} className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {months.map((m) => (
                  <SelectItem key={m} value={m}>
                    {monthLabel(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {staff.data && (
              <p className="text-muted-foreground text-xs">
                Applies to {staff.data.total} employee{staff.data.total === 1 ? '' : 's'}
              </p>
            )}
          </div>
        )}
        {wrong && <p className="text-danger text-xs">{wrong}</p>}
        {error && <p className="text-danger text-sm">{error}</p>}
        {canEdit && (
          <Button type="submit" disabled={!!wrong || !changed || save.isPending || cancel.isPending}>
            Save
          </Button>
        )}
      </form>
    </section>
  );
}

const whole = (v: number | null, max: number) => v !== null && Number.isInteger(v) && v >= 0 && v <= max;
const hoursOk = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 24;

/** Probation & notice. */
function ProbationForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  type Value = { months: number | null; noticeDays: number | null };
  return (
    <SimplePolicyForm<Value>
      policy={policy}
      canEdit={canEdit}
      normalize={(raw) => {
        const r = raw as ProbationPolicyDto;
        return { months: r.months, noticeDays: r.noticeDays };
      }}
      problem={(v) =>
        whole(v.months, 24) && whole(v.noticeDays, 365)
          ? null
          : 'Probation is 0 to 24 whole months; notice is 0 to 365 whole days.'
      }
    >
      {(v, set) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <NumberField
              id="prob-months"
              label="Probation"
              suffix="months"
              value={v.months}
              onChange={(x) => set({ ...v, months: x })}
            />
            <p className="text-muted-foreground text-xs">
              From the joining date. 0 means no probation. People already onboarded keep their own
              end date.
            </p>
          </div>
          <div className="space-y-1">
            <NumberField
              id="prob-notice"
              label="Notice period"
              suffix="days"
              value={v.noticeDays}
              onChange={(x) => set({ ...v, noticeDays: x })}
            />
            <p className="text-muted-foreground text-xs">
              For everybody who resigns. Notice not served is deducted at the final settlement.
            </p>
          </div>
        </div>
      )}
    </SimplePolicyForm>
  );
}

/** The statutory screens that share one stored policy: PF & ESIC, PT & LWF, Gratuity & wages. */
function StatutoryForm({ policy, canEdit, item }: { policy: HrPolicyDto; canEdit: boolean; item: SettingsItem }) {
  return (
    <SimplePolicyForm<IndiaStatutoryDto>
      policy={policy}
      canEdit={canEdit}
      title={item.label}
      description={item.description}
      normalize={(raw) => structuredClone(raw as IndiaStatutoryDto)}
      problem={(v) => clientProblem('statutory.in', v)}
    >
      {(v, set) => <StatutoryEditor value={v} onChange={set} sections={item.sections} />}
    </SimplePolicyForm>
  );
}

/** Income tax (TDS). */
function IncomeTaxForm({ policy, canEdit, item }: { policy: HrPolicyDto; canEdit: boolean; item: SettingsItem }) {
  return (
    <SimplePolicyForm<IncomeTaxPolicyDto>
      policy={policy}
      canEdit={canEdit}
      title={item.label}
      description={item.description}
      normalize={(raw) => structuredClone(raw as IncomeTaxPolicyDto)}
      problem={() => null}
    >
      {(v, set) => <IncomeTaxEditor value={v} onChange={set} />}
    </SimplePolicyForm>
  );
}

/** Pay cycle: how a day's pay is worked out, and the payment day. */
function PayCycleForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  return (
    <SimplePolicyForm<PayCyclePolicyDto>
      policy={policy}
      canEdit={canEdit}
      normalize={(raw) => {
        const r = raw as PayCyclePolicyDto;
        return { prorationBasis: r.prorationBasis, payDay: r.payDay };
      }}
      problem={(v) => (whole(v.payDay, 31) && v.payDay >= 1 ? null : 'The payment day is 1 to 31.')}
    >
      {(v, set) => <PayCycleEditor value={v} onChange={set} />}
    </SimplePolicyForm>
  );
}

/** Leave year: which month it starts in. */
function LeaveYearForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  type Value = { startMonth: number };
  return (
    <SimplePolicyForm<Value>
      policy={policy}
      canEdit={canEdit}
      normalize={(raw) => ({ startMonth: (raw as Value).startMonth })}
      problem={() => null}
    >
      {(v, set) => <LeaveYearEditor value={v} onChange={set} />}
    </SimplePolicyForm>
  );
}

/** Shifts: the one company working day. */
function ShiftsForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  return (
    <SimplePolicyForm<AttendancePolicyDto>
      policy={policy}
      canEdit={canEdit}
      fromMonth
      normalize={(raw) => {
        const r = raw as AttendancePolicyDto;
        return {
          shiftStart: r.shiftStart,
          graceMinutes: r.graceMinutes,
          fullDayHours: r.fullDayHours,
          halfDayHours: r.halfDayHours,
          missingCheckout: r.missingCheckout,
        };
      }}
      problem={(v) => {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.shiftStart ?? '')) return 'Pick the start time.';
        if (!whole(v.graceMinutes, 240)) return 'Late after is 0 to 240 whole minutes.';
        if (!hoursOk(v.fullDayHours) || !hoursOk(v.halfDayHours)) return 'Hours are between 0 and 24.';
        if (v.fullDayHours > 0 && v.halfDayHours > v.fullDayHours)
          return 'Hours for a half day cannot be more than for a full day.';
        return null;
      }}
    >
      {(v, set) => <AttendanceEditor value={v} onChange={set} />}
    </SimplePolicyForm>
  );
}

/** Weekly days off: the company pattern. */
function WeeklyOffForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  return (
    <SimplePolicyForm<WeeklyOffPolicyDto>
      policy={policy}
      canEdit={canEdit}
      fromMonth
      normalize={(raw) => ({ rule: (raw as WeeklyOffPolicyDto).rule })}
      problem={(v) => (v.rule ? null : 'Pick at least one day off.')}
    >
      {(v, set) => <WeeklyOffEditor value={v} onChange={set} />}
    </SimplePolicyForm>
  );
}

/** Overtime: on or off, the standard day and the rate an hour. */
function OvertimeForm({ policy, canEdit }: { policy: HrPolicyDto; canEdit: boolean }) {
  return (
    <SimplePolicyForm<OvertimePolicyDto>
      policy={policy}
      canEdit={canEdit}
      normalize={(raw) => {
        const r = raw as OvertimePolicyDto;
        return { mode: r.mode, standardMinutes: r.standardMinutes, ratePerHour: r.ratePerHour ?? 100, graceMinutes: r.graceMinutes ?? 0, stepMinutes: r.stepMinutes ?? 1 };
      }}
      problem={(v) => {
        if (v.mode !== 'PAY') return null;
        if (!(v.standardMinutes >= 60 && v.standardMinutes <= 960))
          return 'The standard day is between 1 and 16 hours.';
        if (!(Number.isInteger(v.ratePerHour) && v.ratePerHour >= 1 && v.ratePerHour <= 100000)) return 'The overtime pay per hour is a whole number of rupees, 1 or more.';
        return null;
      }}
    >
      {(v, set) => <OvertimeEditor value={v} onChange={set} />}
    </SimplePolicyForm>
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
export function WeeklyOffEditor({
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
        Reads as: {value.rule ? describePolicy('weeklyOff', value) : 'no days off'}. A person with
        their own weekly off on their profile keeps it.
      </p>
    </div>
  );
}

export function AttendanceEditor({
  value: v,
  onChange,
}: {
  value: AttendancePolicyDto;
  onChange: (v: AttendancePolicyDto) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="att-start" className="text-sm font-medium">
            Start time
          </Label>
          <Input
            id="att-start"
            type="time"
            value={v.shiftStart}
            onChange={(e) => onChange({ ...v, shiftStart: e.target.value })}
          />
          <p className="text-muted-foreground text-xs">When the working day begins.</p>
        </div>
        <div className="space-y-1">
          <NumberField
            id="att-grace"
            label="Late after"
            suffix="minutes"
            value={v.graceMinutes}
            onChange={(x) => onChange({ ...v, graceMinutes: num(x) })}
          />
          <p className="text-muted-foreground text-xs">
            Checking in later than the start time plus this is marked late. Late costs no pay.
          </p>
        </div>
        <div className="space-y-1">
          <NumberField
            id="att-full"
            label="Full day"
            suffix="hours worked"
            value={v.fullDayHours}
            onChange={(x) => onChange({ ...v, fullDayHours: num(x) })}
          />
          <p className="text-muted-foreground text-xs">
            0 means any check-in is a full day.
          </p>
        </div>
        <div className="space-y-1">
          <NumberField
            id="att-half"
            label="Half day"
            suffix="hours worked"
            value={v.halfDayHours}
            onChange={(x) => onChange({ ...v, halfDayHours: num(x) })}
          />
          <p className="text-muted-foreground text-xs">
            Below this the day is absent. 0 means anything short of a full day is a half day.
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="att-miss" className="text-sm font-medium">
            Missing check-out counts as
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
              <SelectItem value="HALF">Half day</SelectItem>
              <SelectItem value="FULL">Full day</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        Reads as: {describePolicy('attendance', v)}.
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

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** How often Labour Welfare Fund is taken: every month, twice a year or once a year. */
function LwfMonths({
  id,
  months,
  onChange,
}: {
  id: string;
  months: number[];
  onChange: (m: number[]) => void;
}) {
  const sorted = [...months].sort((a, b) => a - b);
  const freq =
    sorted.length === 12
      ? 'MONTHLY'
      : sorted.length === 2
        ? 'TWICE'
        : sorted.length === 1
          ? 'ONCE'
          : 'CUSTOM';
  const pick = (value: number, slot: number) => {
    const next = [...sorted];
    next[slot] = value;
    onChange([...new Set(next)].sort((a, b) => a - b));
  };
  const monthSelect = (slot: number, label: string) => (
    <Select value={String(sorted[slot] ?? 1)} onValueChange={(v) => pick(Number(v), slot)}>
      <SelectTrigger aria-label={label} className="w-24">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {MONTH_NAMES.map((n, i) => (
          <SelectItem key={n} value={String(i + 1)}>
            {n}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        How often
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={freq}
          onValueChange={(v) =>
            onChange(
              v === 'MONTHLY'
                ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                : v === 'TWICE'
                  ? [6, 12]
                  : v === 'ONCE'
                    ? [12]
                    : sorted,
            )
          }
        >
          <SelectTrigger id={id} className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="MONTHLY">Every month</SelectItem>
            <SelectItem value="TWICE">Twice a year</SelectItem>
            <SelectItem value="ONCE">Once a year</SelectItem>
            {freq === 'CUSTOM' && <SelectItem value="CUSTOM">Custom</SelectItem>}
          </SelectContent>
        </Select>
        {freq === 'TWICE' && (
          <>
            {monthSelect(0, 'First month')}
            {monthSelect(1, 'Second month')}
          </>
        )}
        {freq === 'ONCE' && monthSelect(0, 'Month')}
        {freq === 'CUSTOM' && (
          <span className="text-muted-foreground text-xs">
            {sorted.map((m) => MONTH_NAMES[m - 1]).join(', ') || 'No month set'}
          </span>
        )}
      </div>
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
export function EntitlementEditor({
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

/** Overtime: one company rule. On or off, the length of a standard day, and the rupees for each overtime hour. */
function OvertimeEditor({
  value: v,
  onChange,
}: {
  value: OvertimePolicyDto;
  onChange: (v: OvertimePolicyDto) => void;
}) {
  const [hoursText, setHoursText] = useState(() => String(+(v.standardMinutes / 60).toFixed(2)));
  const [rateText, setRateText] = useState(() => String(v.ratePerHour));
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Switch
          checked={v.mode === 'PAY'}
          onCheckedChange={(c) => onChange({ ...v, mode: c ? 'PAY' : 'OFF' })}
        />{' '}
        Add overtime to payroll automatically
      </label>
      {v.mode === 'PAY' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ot-hours" className="text-sm font-medium">
              Standard day (hours)
            </Label>
            <Input
              id="ot-hours"
              inputMode="decimal"
              className="tabular"
              value={hoursText}
              onChange={(e) => {
                setHoursText(e.target.value);
                const h = Number(e.target.value);
                onChange({
                  ...v,
                  standardMinutes: e.target.value.trim() !== '' && Number.isFinite(h) ? Math.round(h * 60) : NaN,
                });
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ot-rate" className="text-sm font-medium">
              Overtime pay per hour (₹)
            </Label>
            <Input
              id="ot-rate"
              inputMode="numeric"
              className="tabular"
              value={rateText}
              onChange={(e) => {
                setRateText(e.target.value);
                const r = Number(e.target.value);
                onChange({ ...v, ratePerHour: e.target.value.trim() !== '' && Number.isFinite(r) ? r : NaN });
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ot-grace" className="text-sm font-medium">
              Ignore the first
            </Label>
            <Select value={String(v.graceMinutes)} onValueChange={(x) => onChange({ ...v, graceMinutes: Number(x) })}>
              <SelectTrigger id="ot-grace" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {OVERTIME_GRACES.map((g) => (
                  <SelectItem key={g} value={String(g)}>{g === 0 ? 'Nothing: count every minute' : `${g} minutes of overtime`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ot-step" className="text-sm font-medium">
              Count overtime
            </Label>
            <Select value={String(v.stepMinutes)} onValueChange={(x) => onChange({ ...v, stepMinutes: Number(x) })}>
              <SelectTrigger id="ot-step" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {OVERTIME_STEPS.map((s) => (
                  <SelectItem key={s.value} value={String(s.value)}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
      {v.mode === 'PAY' && <p className="text-muted-foreground text-xs">{overtimeExample(v)}</p>}
      <p className="text-muted-foreground text-xs">
        Hours beyond the standard day, and every hour on a weekly off or holiday, are overtime. A person can have their own rate, grace and counting on their profile. When this is off, overtime is still counted, and only people whose profile is set to Custom are paid. A person set to No overtime is never paid.
      </p>
    </div>
  );
}
