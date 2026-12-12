'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type {
  SalaryComponentDto,
  SalaryOverridesDto,
  SalaryRevisionDto,
  UserDto,
} from '@vastu/contracts';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import {
  useEmployeeSalary,
  useSalaryPreview,
  useSalaryTemplates,
  useSaveSalaryTemplate,
  useSetEmployeeSalary,
} from '@/lib/api/hr-salary';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { parseCtc } from '@/lib/hr-salary';
import { BreakdownTable } from './breakdown-table';
import { ComponentDialog } from './component-dialog';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Setting a person's CTC from a date: template, CTC, a note, personal rules from the table, and a live breakdown. */
export function SetSalaryForm({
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
  const own = (templates.data ?? []).find((t) => t.personalFor === user.id) ?? null;
  const saveOwn = useSaveSalaryTemplate(own?.id ?? null);
  const active = (templates.data ?? []).filter((t) => t.active || t.personalFor);
  const [templateId, setTemplateId] = useState<string>(latest?.templateId ?? '');
  const [ctcText, setCtcText] = useState(latest ? String(latest.ctcAnnual) : '');
  const [from, setFrom] = useState(businessDate());
  const [note, setNote] = useState('');
  const [overrides, setOverrides] = useState<SalaryOverridesDto>(latest?.overrides ?? {});
  const [overriding, setOverriding] = useState<string | null>(null);
  // Parts added or taken out for this person only: their own copy of the structure.
  const [custom, setCustom] = useState<SalaryComponentDto[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = active.find((t) => t.id === templateId) ?? null;
  // Personal rules for parts the chosen template does not have are dropped, not sent.
  const components = custom ?? chosen?.components ?? [];
  const kept = chosen
    ? Object.fromEntries(Object.entries(overrides).filter(([c]) => components.some((x) => x.code === c)))
    : {};
  // Basic and the part that takes up the rest of the CTC hold the structure together.
  const canRemove = (code: string) => {
    const c = components.find((x) => x.code === code);
    return !!c && c.code !== 'BASIC' && c.calc.type !== 'BALANCE';
  };
  const ctc = parseCtc(ctcText);
  const state = profile.data?.workState ?? undefined;
  const preview = useSalaryPreview(
    chosen && ctc !== null
      ? {
          ...(custom ? { components: custom } : { templateId: chosen.id }),
          ctcAnnual: ctc,
          on: from || undefined,
          overrides: kept,
          ...(state ? { state } : {}),
        }
      : null,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return setError('Pick a salary template.');
    if (ctc === null) return setError('Enter the CTC a year, e.g. 3,00,000 or 4.5L.');
    setError(null);
    try {
      let templateToUse = chosen;
      if (custom) {
        // Their own copy of the structure; the company's template is not touched.
        templateToUse = await saveOwn.mutateAsync({
          name: own?.name ?? `${user.name} (own structure ${user.id.slice(-4)})`,
          description: null,
          components: custom,
          active: true,
          personalFor: user.id,
        });
      }
      await save.mutateAsync({
        effectiveFrom: from,
        templateId: templateToUse.id,
        ctcAnnual: ctc,
        overrides: kept,
        note: note.trim() || null,
      });
      toast.success(`Salary saved from ${formatDay(from)}`);
      onDone();
    } catch (err) {
      setError(message(err));
    }
  }

  if (templates.isPending) return <Skeleton className="h-40 w-full" />;
  if (active.length === 0)
    return (
      <p className="text-sm">
        There are no salary templates yet. Set one up in HR settings → Salary structure first.
      </p>
    );

  const comp = components.find((c) => c.code === overriding);
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sal-tpl">Template</Label>
          <Select
            value={templateId}
            onValueChange={(v) => {
              setTemplateId(v);
              setCustom(null);
            }}
          >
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

      {preview.isError ? (
        <p className="text-danger text-sm">{message(preview.error)}</p>
      ) : preview.data ? (
        <div className="space-y-2">
          <BreakdownTable
            breakdown={preview.data}
            dim={preview.isFetching}
            onEdit={setOverriding}
            onReset={(code) =>
              setOverrides((o) => {
                const n = { ...o };
                delete n[code];
                return n;
              })
            }
            onRemove={(code) => setCustom(components.filter((c) => c.code !== code))}
            canRemove={canRemove}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add a part
            </Button>
            <p className="text-muted-foreground text-xs">
              {custom
                ? `Own structure for ${user.name}; the template stays as it is. `
                : `Use the pencil, the bin or Add a part to change the structure for ${user.name} only; the template stays as it is. `}
              {custom && (
                <button type="button" className="text-primary underline underline-offset-2" onClick={() => setCustom(null)}>
                  Back to the template
                </button>
              )}
            </p>
          </div>
        </div>
      ) : null}

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending || saveOwn.isPending}>
          {save.isPending || saveOwn.isPending ? 'Saving…' : 'Save salary'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
      </div>

      {adding && (
        <ComponentDialog
          initial={null}
          all={components}
          title={`Add a part for ${user.name}`}
          onClose={() => setAdding(false)}
          onSave={(c) => {
            setCustom([...components, c]);
            setAdding(false);
          }}
        />
      )}
      {comp && chosen && (
        <ComponentDialog
          calcOnly
          title={`${comp.name} for ${user.name}`}
          initial={comp}
          all={components}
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

/** The change-CTC form, in place: loads the latest revision, then shows the form with its live table. */
export function SalaryEditor({ user, onDone }: { user: UserDto; onDone: () => void }) {
  const q = useEmployeeSalary(user.id);
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <p className="text-danger text-sm">{message(q.error)}</p>;
  return <SetSalaryForm user={user} latest={q.data.revisions[0] ?? null} onDone={onDone} />;
}
