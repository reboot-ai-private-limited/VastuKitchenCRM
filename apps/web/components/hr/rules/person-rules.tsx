'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  SIMPLE_POLICY_BASE_DATE,
  type AttendancePolicyDto,
  type HrPolicyType,
  type LeaveEntitlementPolicyDto,
  type WeeklyOffPolicyDto,
} from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useUpdateEmployee } from '@/lib/api/hr';
import {
  useDeleteHrPolicyVersion,
  useExplainPolicy,
  useHrPolicies,
  useSaveHrPolicy,
} from '@/lib/api/hr-settings';
import { describePolicy } from '@/lib/hr-settings';
import { AttendanceEditor, EntitlementEditor, WeeklyOffEditor } from '../hr-settings-view';

const fail = (e: unknown) =>
  toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

type Person = { id: string; name: string; weeklyOff: string | null };

/**
 * The rules that can differ for one person: weekly days off, shift and leave. Each row says what
 * applies today and whose rule it is; "Change" gives this person their own, "Back to the company
 * rule" takes it away. Used while onboarding and on the profile.
 */
export function PersonRules({ person }: { person: Person }) {
  return (
    <div className="divide-y rounded-lg border text-sm">
      <WeeklyOffRow person={person} />
      <PolicyRow person={person} type="attendance" label="Shift" />
      <PolicyRow person={person} type="leaveEntitlement" label="Leave" />
    </div>
  );
}

function RowShell({
  label,
  text,
  own,
  busy,
  onChange,
  onBack,
}: {
  label: string;
  text: string;
  own: boolean;
  busy?: boolean;
  onChange: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 p-3">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">
          {label}{' '}
          <Badge variant={own ? 'default' : 'outline'} className="ml-1">
            {own ? 'This person only' : 'Company rule'}
          </Badge>
        </p>
        <p className="text-muted-foreground text-xs">{text}</p>
      </div>
      <div className="flex shrink-0 gap-1">
        {own && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onBack}>
            Back to the company rule
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={onChange}>
          Change
        </Button>
      </div>
    </div>
  );
}

function EditDialog({
  title,
  description,
  problem,
  busy,
  onSave,
  onClose,
  children,
}: {
  title: string;
  description: string;
  problem: string | null;
  busy: boolean;
  onSave: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        {problem && (
          <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
            {problem}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave} disabled={busy || !!problem}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WeeklyOffRow({ person }: { person: Person }) {
  const policies = useHrPolicies();
  const update = useUpdateEmployee(person.id);
  const [editing, setEditing] = useState<WeeklyOffPolicyDto | null>(null);
  if (policies.isPending) return <Skeleton className="m-3 h-10" />;
  const company = policies.data?.find((p) => p.type === 'weeklyOff');
  const companyRule = (company?.current as WeeklyOffPolicyDto | undefined)?.rule ?? 'SUN';
  const rule = person.weeklyOff ?? companyRule;
  const save = (weeklyOff: string | null, done: () => void) =>
    update.mutate({ weeklyOff }, { onSuccess: () => (toast.success('Saved'), done()), onError: fail });
  return (
    <>
      <RowShell
        label="Weekly days off"
        text={describePolicy('weeklyOff', { rule })}
        own={!!person.weeklyOff}
        busy={update.isPending}
        onChange={() => setEditing({ rule })}
        onBack={() => save(null, () => undefined)}
      />
      {editing && (
        <EditDialog
          title={`Weekly days off for ${person.name}`}
          description="Their own days off instead of the company's. Everyone else keeps the company's."
          problem={editing.rule ? null : 'Pick at least one day off.'}
          busy={update.isPending}
          onClose={() => setEditing(null)}
          onSave={() => save(editing.rule, () => setEditing(null))}
        >
          <WeeklyOffEditor value={editing} onChange={setEditing} />
        </EditDialog>
      )}
    </>
  );
}

/** Shift and leave: a rule saved for this person, from the first day. */
function PolicyRow({
  person,
  type,
  label,
}: {
  person: Person;
  type: Extract<HrPolicyType, 'attendance' | 'leaveEntitlement'>;
  label: string;
}) {
  const explain = useExplainPolicy(type, person.id);
  const save = useSaveHrPolicy(type);
  const remove = useDeleteHrPolicyVersion(type);
  const [editing, setEditing] = useState<unknown>(null);
  const scope = { level: 'EMPLOYEE', ref: person.id } as const;
  if (explain.isPending) return <Skeleton className="m-3 h-10" />;
  const e = explain.data;
  if (!e) return <p className="text-danger p-3 text-xs">Could not work out {label.toLowerCase()}.</p>;
  const own = e.source?.scope.level === 'EMPLOYEE';
  const problem =
    editing === null
      ? null
      : type === 'attendance'
        ? attendanceProblem(editing as AttendancePolicyDto)
        : null;
  return (
    <>
      <RowShell
        label={label}
        text={describePolicy(type, e.value)}
        own={own}
        busy={remove.isPending}
        onChange={() => setEditing(structuredClone(e.value))}
        onBack={() =>
          remove.mutate(
            { effectiveFrom: e.source!.effectiveFrom, scope },
            { onSuccess: () => toast.success('Back to the company rule'), onError: fail },
          )
        }
      />
      {editing !== null && (
        <EditDialog
          title={`${label} for ${person.name}`}
          description={
            type === 'attendance'
              ? 'Their own start time and hours instead of the company shift.'
              : 'Their own leave days instead of each leave type’s. It starts as a copy of what they have now; list every leave type that should differ.'
          }
          problem={problem}
          busy={save.isPending}
          onClose={() => setEditing(null)}
          onSave={() =>
            save.mutate(
              { effectiveFrom: SIMPLE_POLICY_BASE_DATE, payload: editing, note: null, scope },
              { onSuccess: () => (toast.success('Saved'), setEditing(null)), onError: fail },
            )
          }
        >
          {type === 'attendance' ? (
            <AttendanceEditor value={editing as AttendancePolicyDto} onChange={setEditing} />
          ) : (
            <EntitlementEditor value={editing as LeaveEntitlementPolicyDto} onChange={setEditing} />
          )}
        </EditDialog>
      )}
    </>
  );
}

function attendanceProblem(v: AttendancePolicyDto): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.shiftStart ?? '')) return 'Pick the start time.';
  const ok = (n: unknown, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
  if (!ok(v.graceMinutes, 240)) return 'Late after is 0 to 240 whole minutes.';
  if (!ok(v.fullDayHours, 24) || !ok(v.halfDayHours, 24)) return 'Hours are between 0 and 24.';
  if (v.fullDayHours > 0 && v.halfDayHours > v.fullDayHours)
    return 'Hours for a half day cannot be more than for a full day.';
  return null;
}
