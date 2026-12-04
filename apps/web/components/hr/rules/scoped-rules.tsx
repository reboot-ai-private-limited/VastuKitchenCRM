'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { STAFF_ROLES, EMPLOYMENT_TYPES, type HrPolicyDto, type HrScopeDto } from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useDesignationList, useEmployees } from '@/lib/api/hr';
import { useDeleteHrPolicyVersion } from '@/lib/api/hr-settings';
import { formatDay } from '@/lib/format';
import { DEFAULT_EMPLOYEE_FILTERS, ROLE_LABEL } from '@/lib/hr';
import { describePolicy, shiftCells } from '@/lib/hr-settings';

const KIND_LABEL = {
  DESIGNATION: 'Designation',
  EMPLOYEE: 'One person',
  ROLE: 'Role',
  EMPLOYMENT_TYPE: 'Employment type',
} as const;
type Kind = keyof typeof KIND_LABEL;

/** "Senior Designer", "Ravi Sharma", "Sales", "Contractual" — what a scope is called to a person. */
export function scopeName(
  s: { level: HrScopeDto['level']; ref: string | null },
  refName: string | null,
): string {
  if (s.level === 'ORG') return 'Everyone';
  if (s.level === 'ROLE') return ROLE_LABEL[s.ref as keyof typeof ROLE_LABEL] ?? s.ref ?? '';
  if (s.level === 'EMPLOYMENT_TYPE')
    return s.ref === 'CONTRACTUAL' ? 'Contractual staff' : 'Salaried staff';
  return refName ?? s.ref ?? '';
}

/**
 * "Rules for specific people": versions aimed at a designation, a person, a role or an employment
 * type, and a way to add one. The editor itself is the card's own (`renderEditor`).
 */
export function ScopedRules({
  policy: p,
  canEdit,
  renderEditor,
  exclude = [],
  defaultRow,
}: {
  policy: HrPolicyDto;
  canEdit: boolean;
  /** The company rule as the first row of the table. */
  defaultRow?: { rule: string; payload?: unknown; from: string | null; onEdit: (() => void) | null };
  /** Levels shown elsewhere (the designation table), left out here. */
  exclude?: HrScopeDto['level'][];
  renderEditor: (targets: HrScopeDto[], onDone: () => void) => ReactNode;
}) {
  const remove = useDeleteHrPolicyVersion(p.type);
  const shifts = p.type === 'attendance';
  const [step, setStep] = useState<'idle' | 'pick' | 'edit'>('idle');
  const [targets, setTargets] = useState<HrScopeDto[]>([]);
  const scoped = p.versions
    .filter((v) => v.scope.level !== 'ORG' && !exclude.includes(v.scope.level))
    .sort(
      (a, b) =>
        a.scope.level.localeCompare(b.scope.level) ||
        (a.refName ?? '').localeCompare(b.refName ?? '') ||
        b.effectiveFrom.localeCompare(a.effectiveFrom),
    );
  const fail = (e: unknown) =>
    toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

  return (
    <section className="bg-card overflow-hidden rounded-[10px] border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">
          Who it applies to <Badge variant="secondary">{scoped.length + 1}</Badge>
        </h3>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            {shifts ? (
              <>
                <TableHead>Shift</TableHead>
                <TableHead>Start – end</TableHead>
                <TableHead>Break</TableHead>
                <TableHead>Grace</TableHead>
                <TableHead>Full day</TableHead>
                <TableHead>Half day</TableHead>
                <TableHead>Applies to</TableHead>
              </>
            ) : (
              <>
                <TableHead>Applies to</TableHead>
                <TableHead>Rule</TableHead>
              </>
            )}
            <TableHead>From</TableHead>
            <TableHead className="w-px">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {defaultRow && (
            <TableRow>
              {shifts && defaultRow.payload ? (
                <ShiftCells payload={defaultRow.payload} who={<span className="font-medium">Everyone <Badge variant="outline" className="ml-1">Company rule</Badge></span>} />
              ) : (
                <>
                  <TableCell className="font-medium">Everyone <Badge variant="outline" className="ml-1">Company rule</Badge></TableCell>
                  <TableCell className="whitespace-normal">{defaultRow.rule}</TableCell>
                </>
              )}
              <TableCell className="text-muted-foreground">{defaultRow.from ? formatDay(defaultRow.from) : 'Default'}</TableCell>
              <TableCell>
                {canEdit && defaultRow.onEdit && (
                  <Button variant="ghost" size="sm" onClick={defaultRow.onEdit}>
                    Edit
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )}
          {scoped.map((v) => (
            <TableRow key={`${v.scope.level}:${v.scope.ref}:${v.effectiveFrom}`}>
              {shifts ? (
                <ShiftCells
                  payload={v.payload}
                  who={
                    <>
                      <Badge variant="outline" className="mr-1.5">
                        {KIND_LABEL[v.scope.level as Kind] ?? v.scope.level}
                      </Badge>
                      <span className="font-medium">{scopeName(v.scope, v.refName)}</span>
                    </>
                  }
                />
              ) : (
                <>
                  <TableCell>
                    <Badge variant="outline" className="mr-1.5">
                      {KIND_LABEL[v.scope.level as Kind] ?? v.scope.level}
                    </Badge>
                    <span className="font-medium">{scopeName(v.scope, v.refName)}</span>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {describePolicy(p.type, v.payload)}
                    {v.note && <span className="text-muted-foreground"> · {v.note}</span>}
                  </TableCell>
                </>
              )}
              <TableCell className="text-muted-foreground">{formatDay(v.effectiveFrom)}</TableCell>
              <TableCell>
                {canEdit && (
                  <ConfirmButton
                    title={`Remove this rule for ${scopeName(v.scope, v.refName)}?`}
                    description="They follow the next rule down instead (their designation, role, or the company)."
                    onConfirm={() =>
                      remove.mutate(
                        { effectiveFrom: v.effectiveFrom, scope: v.scope },
                        { onSuccess: () => toast.success('Rule removed'), onError: fail },
                      )
                    }
                  >
                    <Button variant="ghost" size="sm" aria-label={`Remove the rule for ${scopeName(v.scope, v.refName)}`}>
                      <Trash2 /> Remove
                    </Button>
                  </ConfirmButton>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="space-y-2 px-4 py-3 empty:hidden">
        {canEdit && step === 'idle' && (
          <Button variant="outline" size="sm" onClick={() => setStep('pick')}>
            <Plus /> Add a rule for…
          </Button>
        )}
        {step === 'pick' && (
          <TargetPicker
            levels={p.scopes.filter((l) => !exclude.includes(l))}
            onCancel={() => setStep('idle')}
            onPick={(t) => {
              setTargets(t);
              setStep('edit');
            }}
          />
        )}
        {step === 'edit' && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">
              For{' '}
              {targets.length === 1
                ? scopeNameOf(targets[0]!)
                : `${targets.length} ${KIND_LABEL[targets[0]!.level as Kind].toLowerCase()}s`}
            </p>
            {renderEditor(targets, () => {
              setStep('idle');
              setTargets([]);
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function ShiftCells({ payload, who }: { payload: unknown; who: ReactNode }) {
  const c = shiftCells(payload);
  return (
    <>
      <TableCell className="font-medium">{c.name}</TableCell>
      <TableCell className="tabular">{c.hours}</TableCell>
      <TableCell>{c.breakText}</TableCell>
      <TableCell>{c.grace}</TableCell>
      <TableCell>{c.fullDay}</TableCell>
      <TableCell>{c.halfDay}</TableCell>
      <TableCell>{who}</TableCell>
    </>
  );
}

// A picked target keeps its readable name in `ref` for designations, roles and types; people are
// picked by id and named from the picker, so the label travels alongside in a small cache.
const pickedNames = new Map<string, string>();
const scopeNameOf = (s: HrScopeDto): string =>
  scopeName(s, s.ref ? (pickedNames.get(s.ref) ?? null) : null);

function TargetPicker({
  levels,
  onPick,
  onCancel,
}: {
  levels: HrScopeDto['level'][];
  onPick: (t: HrScopeDto[]) => void;
  onCancel: () => void;
}) {
  const kinds = (['DESIGNATION', 'EMPLOYEE', 'ROLE', 'EMPLOYMENT_TYPE'] as Kind[]).filter((k) =>
    levels.includes(k),
  );
  const [kind, setKind] = useState<Kind>(kinds[0] ?? 'DESIGNATION');
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const designations = useDesignationList(false, kind === 'DESIGNATION');
  const people = useEmployees({ ...DEFAULT_EMPLOYEE_FILTERS, search, active: true });
  const toggle = (ref: string) =>
    setChosen((c) =>
      c.includes(ref) ? c.filter((x) => x !== ref) : kind === 'DESIGNATION' ? [...c, ref] : [ref],
    );

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1.5">
        <Label htmlFor="scope-kind" className="text-xs">
          This rule applies to
        </Label>
        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v as Kind);
            setChosen([]);
          }}
        >
          <SelectTrigger id="scope-kind" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {kinds.map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {kind === 'DESIGNATION' && (
        <fieldset className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
          <legend className="text-muted-foreground mb-1 text-xs">
            Pick one or more; each gets the same rule
          </legend>
          {(designations.data ?? []).map((d) => (
            <label key={d.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={chosen.includes(d.name)} onCheckedChange={() => toggle(d.name)} />{' '}
              {d.name}
            </label>
          ))}
          {designations.data?.length === 0 && (
            <p className="text-muted-foreground text-xs">
              No designations yet. Add them under Employees → Designations.
            </p>
          )}
        </fieldset>
      )}
      {kind === 'ROLE' && (
        <fieldset className="grid gap-1.5 sm:grid-cols-3">
          {STAFF_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <Checkbox checked={chosen.includes(r)} onCheckedChange={() => toggle(r)} />{' '}
              {ROLE_LABEL[r]}
            </label>
          ))}
        </fieldset>
      )}
      {kind === 'EMPLOYMENT_TYPE' && (
        <fieldset className="grid gap-1.5 sm:grid-cols-2">
          {EMPLOYMENT_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <Checkbox checked={chosen.includes(t)} onCheckedChange={() => toggle(t)} />{' '}
              {t === 'CONTRACTUAL' ? 'Contractual staff' : 'Salaried staff'}
            </label>
          ))}
        </fieldset>
      )}
      {kind === 'EMPLOYEE' && (
        <div className="space-y-2">
          <Input
            aria-label="Find a person"
            placeholder="Search by name or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
            {(people.data?.items ?? []).map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  className={`hover:bg-muted flex w-full items-center justify-between px-3 py-1.5 text-left ${chosen[0] === u.id ? 'bg-muted font-medium' : ''}`}
                  onClick={() => {
                    pickedNames.set(u.id, u.name);
                    toggle(u.id);
                  }}
                >
                  <span>{u.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {u.designation ?? ROLE_LABEL[u.role]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={chosen.length === 0}
          onClick={() => onPick(chosen.map((ref) => ({ level: kind, ref })))}
        >
          Continue
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
