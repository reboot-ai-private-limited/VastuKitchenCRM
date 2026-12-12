'use client';

import { Pencil, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type {
  ComponentCalcDto,
  SalaryOverridesDto,
  SalaryRevisionDto,
  UserDto,
} from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Surface, SurfaceContent, SurfaceDescription, SurfaceHeader, SurfaceTitle } from '@/components/hr/ui/surface';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import {
  useEmployeeSalary,
  useRemoveSalaryRevision,
  useSalaryPreview,
  useSalaryTemplates,
  useSetEmployeeSalary,
} from '@/lib/api/hr-salary';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { describeCalc, parseCtc, rupeesOf } from '@/lib/hr-salary';
import { BreakdownTable } from './breakdown-table';
import { ComponentDialog } from './component-dialog';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** One person's CTC: what applies now, every dated change, and setting a new one. */
export function EmployeeSalarySheet({
  user,
  canEdit,
  startEditing = false,
  onClose,
}: {
  user: UserDto;
  canEdit: boolean;
  /** Open straight on the change-CTC form (the Edit button of the Salary tab). */
  startEditing?: boolean;
  onClose: () => void;
}) {
  const q = useEmployeeSalary(user.id);
  const remove = useRemoveSalaryRevision(user.id);
  const [setting, setSetting] = useState(startEditing && canEdit);
  const today = businessDate();

  return (
    <Surface open onOpenChange={(o) => !o && onClose()}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-xl">
        <SurfaceHeader>
          <SurfaceTitle>Salary · {user.name}</SurfaceTitle>
          <SurfaceDescription>
            {q.data?.current
              ? `${formatINR(q.data.current.ctcAnnual)} a year on ${q.data.current.templateName}, since ${formatDay(q.data.current.effectiveFrom)}`
              : 'No CTC set yet. Until one is, the salary sheet uses their fixed monthly salary.'}
          </SurfaceDescription>
        </SurfaceHeader>
        <div className="space-y-5 px-4 pb-6">
          {q.isPending ? (
            <Skeleton className="h-64 w-full" />
          ) : q.isError ? (
            <p className="text-danger text-sm">{message(q.error)}</p>
          ) : setting ? (
            <SetSalaryForm
              user={user}
              latest={q.data.revisions[0] ?? null}
              onDone={() => (startEditing ? onClose() : setSetting(false))}
            />
          ) : (
            <>
              {canEdit && (
                <Button onClick={() => setSetting(true)}>
                  {q.data.current || q.data.revisions.length ? 'Change CTC from a date' : 'Set CTC'}
                </Button>
              )}
              {q.data.current && <BreakdownTable breakdown={q.data.current.breakdown} />}
              {q.data.revisions.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">History</h3>
                  <ol className="divide-y rounded-lg border text-sm">
                    {q.data.revisions.map((r) => (
                      <HistoryRow
                        key={r.id}
                        r={r}
                        inForce={q.data.current?.id === r.id}
                        upcoming={r.effectiveFrom > today}
                        canEdit={canEdit}
                        onRemove={() =>
                          remove.mutate(r.id, {
                            onSuccess: () => toast.success('Salary change removed'),
                            onError: (e) => toast.error(message(e)),
                          })
                        }
                      />
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}
        </div>
      </SurfaceContent>
    </Surface>
  );
}

function HistoryRow({
  r,
  inForce,
  upcoming,
  canEdit,
  onRemove,
}: {
  r: SalaryRevisionDto;
  inForce: boolean;
  upcoming: boolean;
  canEdit: boolean;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium">From {formatDay(r.effectiveFrom)}:</span>{' '}
          {formatINR(r.ctcAnnual)} a year · take-home {rupeesOf(r.breakdown.monthly.net)} a month
        </p>
        <p className="text-muted-foreground text-xs">
          {r.templateName}
          {Object.keys(r.overrides).length > 0 &&
            ` · ${Object.keys(r.overrides).length} personal rule${Object.keys(r.overrides).length === 1 ? '' : 's'}`}
          {r.note && ` · ${r.note}`}
          {r.createdByName && ` · by ${r.createdByName}`}
        </p>
      </div>
      {inForce && <Badge>In force</Badge>}
      {upcoming && <Badge variant="outline">Upcoming</Badge>}
      {canEdit && (
        <ConfirmButton
          title={`Remove the salary from ${formatDay(r.effectiveFrom)}?`}
          description="The salary before it carries on in its place."
          onConfirm={onRemove}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove the salary from ${formatDay(r.effectiveFrom)}`}
          >
            <Trash2 />
          </Button>
        </ConfirmButton>
      )}
    </li>
  );
}

function SetSalaryForm({
  user,
  latest,
  onDone,
}: {
  user: UserDto;
  latest: SalaryRevisionDto | null;
  onDone: () => void;
}) {
  const templates = useSalaryTemplates({ forUser: user.id });
  const profile = useEmployeeProfile(user.id);
  const save = useSetEmployeeSalary(user.id);
  const active = (templates.data ?? []).filter((t) => t.active || t.personalFor);
  const [templateId, setTemplateId] = useState<string>(latest?.templateId ?? '');
  const [ctcText, setCtcText] = useState(latest ? String(latest.ctcAnnual) : '');
  const [from, setFrom] = useState(businessDate());
  const [note, setNote] = useState('');
  const [overrides, setOverrides] = useState<SalaryOverridesDto>(latest?.overrides ?? {});
  const [overriding, setOverriding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chosen = active.find((t) => t.id === templateId) ?? null;
  // Personal rules for parts the chosen template does not have are dropped, not sent.
  const kept = chosen
    ? Object.fromEntries(
        Object.entries(overrides).filter(([c]) => chosen.components.some((x) => x.code === c)),
      )
    : {};
  const ctc = parseCtc(ctcText);
  const state = profile.data?.workState ?? undefined;
  const preview = useSalaryPreview(
    chosen && ctc !== null
      ? {
          templateId: chosen.id,
          ctcAnnual: ctc,
          on: from || undefined,
          overrides: kept,
          ...(state ? { state } : {}),
        }
      : null,
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return setError('Pick a salary template.');
    if (ctc === null) return setError('Enter the CTC a year, e.g. 3,00,000 or 4.5L.');
    setError(null);
    save.mutate(
      {
        effectiveFrom: from,
        templateId: chosen.id,
        ctcAnnual: ctc,
        overrides: kept,
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(`Salary saved from ${formatDay(from)}`);
          onDone();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  if (templates.isPending) return <Skeleton className="h-40 w-full" />;
  if (active.length === 0)
    return (
      <p className="text-sm">
        There are no salary templates yet. Set one up in HR settings → Salary structure first.
      </p>
    );

  const comp = chosen?.components.find((c) => c.code === overriding);
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sal-tpl">Template</Label>
          <Select value={templateId} onValueChange={setTemplateId}>
            <SelectTrigger id="sal-tpl">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {active.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.personalFor ? 'Own structure for this person' : t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sal-ctc">CTC a year</Label>
          <Input
            id="sal-ctc"
            inputMode="decimal"
            className="tabular"
            placeholder="3,00,000 or 4.5L"
            value={ctcText}
            onChange={(e) => setCtcText(e.target.value)}
          />
          {ctc !== null && (
            <p className="text-muted-foreground text-xs">
              {formatINR(ctc)} · {formatINR(ctc / 12)} a month
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sal-from">From</Label>
          <Input
            id="sal-from"
            type="date"
            required
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sal-note">Note (optional)</Label>
          <Input
            id="sal-note"
            maxLength={300}
            placeholder="Annual increment"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {!state && (
        <p className="text-muted-foreground text-xs">
          No work state in their HR profile: professional tax uses the default slabs.
        </p>
      )}

      {chosen && (
        <details className="rounded-md border p-3 text-sm" open={Object.keys(kept).length > 0}>
          <summary className="cursor-pointer font-medium">
            Rules for this person only
            {Object.keys(kept).length ? ` (${Object.keys(kept).length})` : ''}
          </summary>
          <ul className="mt-2 divide-y">
            {chosen.components.map((c) => {
              const own = kept[c.code] as ComponentCalcDto | undefined;
              return (
                <li key={c.code} className="flex items-center gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{c.name}</span>
                    <span className="text-muted-foreground block text-xs">
                      {own ? (
                        <>
                          <s>{describeCalc(c.calc, chosen.components)}</s> →{' '}
                          {describeCalc(own, chosen.components)}
                        </>
                      ) : (
                        describeCalc(c.calc, chosen.components)
                      )}
                    </span>
                  </div>
                  {own ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setOverrides((o) => {
                          const n = { ...o };
                          delete n[c.code];
                          return n;
                        })
                      }
                    >
                      <Undo2 /> Template rule
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setOverriding(c.code)}
                    >
                      <Pencil /> Change
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {preview.isError ? (
        <p className="text-danger text-sm">{message(preview.error)}</p>
      ) : preview.data ? (
        <BreakdownTable breakdown={preview.data} dim={preview.isFetching} />
      ) : null}

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save salary'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>

      {comp && chosen && (
        <ComponentDialog
          calcOnly
          title={`${comp.name} for ${user.name}`}
          initial={comp}
          all={chosen.components}
          onClose={() => setOverriding(null)}
          onSave={(c) => {
            setOverrides((o) => ({ ...o, [c.code]: c.calc }));
            setOverriding(null);
          }}
        />
      )}
    </form>
  );
}
