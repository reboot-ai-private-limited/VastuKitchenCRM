'use client';

import { ArrowRight, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { SalaryComponentDto, SalaryTemplateDto } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import {
  useReapply,
  useReapplyPreview,
  useSalaryPresets,
  useSalaryPreview,
  useSalaryTemplates,
  useSaveSalaryTemplate,
} from '@/lib/api/hr-salary';
import { businessDate, formatDate, formatINR } from '@/lib/format';
import { dependents, describeCalc, KIND_LABEL, parseCtc, rupeesOf } from '@/lib/hr-salary';
import { BreakdownTable } from './breakdown-table';
import { ComponentDialog } from './component-dialog';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Salary templates: start from a preset, edit components with a live preview, re-apply. */
export function SalaryTemplates({
  canEdit,
  canReapply,
}: {
  canEdit: boolean;
  canReapply: boolean;
}) {
  const q = useSalaryTemplates();
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  const [draftFrom, setDraftFrom] = useState<{
    name: string;
    components: SalaryComponentDto[];
  } | null>(null);

  if (q.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  const open = openId === 'new' ? null : q.data.find((t) => t.id === openId);
  // Just created: wait for the list to bring it back before opening it.
  if (openId !== null && openId !== 'new' && !open)
    return <Skeleton className="h-64 w-full rounded-xl" />;
  if (openId !== null && canEdit)
    return (
      <TemplateEditor
        key={openId}
        template={open ?? null}
        start={draftFrom}
        canReapply={canReapply}
        onClose={() => {
          setOpenId(null);
          setDraftFrom(null);
        }}
        onSaved={(t) => setOpenId(t.id)}
      />
    );

  if (q.data.length === 0)
    return canEdit ? (
      <Wizard
        onPick={(name, components) => {
          setDraftFrom({ name, components });
          setOpenId('new');
        }}
      />
    ) : (
      <p className="text-muted-foreground text-sm">No salary templates yet.</p>
    );

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            onClick={() => {
              setDraftFrom(null);
              setOpenId('new');
            }}
          >
            <Plus /> New template
          </Button>
        </div>
      )}
      {q.data.map((t) => (
        <section key={t.id} className="bg-card rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 font-semibold">
                {t.name}
                {!t.active && <Badge variant="outline">Archived</Badge>}
              </h3>
              {t.description && <p className="text-muted-foreground text-sm">{t.description}</p>}
              <p className="text-muted-foreground text-xs">
                {t.components.length} parts · {t.employeeCount}{' '}
                {t.employeeCount === 1 ? 'person' : 'people'} on it · changed{' '}
                {formatDate(t.updatedAt)}
                {t.updatedByName && ` by ${t.updatedByName}`}
              </p>
            </div>
            {canEdit && (
              <Button variant="ghost" onClick={() => setOpenId(t.id)}>
                <Pencil /> Open
              </Button>
            )}
          </div>
          <ComponentList components={t.components} />
        </section>
      ))}
    </div>
  );
}

function Wizard({ onPick }: { onPick: (name: string, components: SalaryComponentDto[]) => void }) {
  const presets = useSalaryPresets();
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-semibold">Set up your salary structure</h3>
        <p className="text-muted-foreground text-sm">
          Pick the closest starting point. You can change every part before saving, and add more
          templates later.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {(presets.data ?? []).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p.name, p.components)}
            className="bg-card hover:border-primary focus-visible:ring-ring rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <p className="font-semibold">{p.name}</p>
            <p className="text-muted-foreground mt-1 text-sm">{p.description}</p>
            <p className="text-primary mt-3 flex items-center gap-1 text-sm font-medium">
              Start from this <ArrowRight className="size-4" />
            </p>
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            onPick('', [
              {
                code: 'BASIC',
                name: 'Basic',
                kind: 'EARNING',
                calc: { type: 'BALANCE' },
                countsAsWages: true,
              },
            ])
          }
          className="bg-card hover:border-primary rounded-xl border border-dashed p-4 text-left"
        >
          <p className="font-semibold">Start blank</p>
          <p className="text-muted-foreground mt-1 text-sm">
            One part that takes the whole CTC; add the rest yourself.
          </p>
        </button>
      </div>
    </div>
  );
}

function ComponentList({
  components,
  onEdit,
  onRemove,
}: {
  components: SalaryComponentDto[];
  onEdit?: (c: SalaryComponentDto) => void;
  onRemove?: (c: SalaryComponentDto) => void;
}) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="data-table w-full text-sm">
        <thead>
          <tr className="text-muted-foreground border-b text-left text-xs">
            <th className="py-1.5 pr-2 font-medium">Name</th>
            <th className="py-1.5 pr-2 font-medium">Code</th>
            <th className="py-1.5 pr-2 font-medium">Rule</th>
            <th className="py-1.5 pr-2 font-medium">Type</th>
            {onEdit && <th className="sr-only">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {components.map((c) => (
            <tr key={c.code} className="border-b last:border-0">
              <td className="py-1.5 pr-2 font-medium">
                {c.name}
                {c.calc.type === 'STATUTORY' && c.calc.handler === 'PTAX' && (
                  <span className="text-muted-foreground block text-xs">Mandatory</span>
                )}
              </td>
              <td className="text-muted-foreground py-1.5 pr-2 font-mono text-xs">{c.code}</td>
              <td className="py-1.5 pr-2">{describeCalc(c.calc, components)}</td>
              <td className="py-1.5 pr-2">{KIND_LABEL[c.kind]}</td>
              {onEdit && (
                <td className="py-1 text-right whitespace-nowrap">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${c.name}`}
                    onClick={() => onEdit(c)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${c.name}`}
                    onClick={() => onRemove?.(c)}
                  >
                    <Trash2 />
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TemplateEditor({
  template,
  start,
  canReapply,
  onClose,
  onSaved,
}: {
  template: SalaryTemplateDto | null;
  start: { name: string; components: SalaryComponentDto[] } | null;
  canReapply: boolean;
  onClose: () => void;
  onSaved: (t: SalaryTemplateDto) => void;
}) {
  const save = useSaveSalaryTemplate(template?.id ?? null);
  const [name, setName] = useState(template?.name ?? start?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [active, setActive] = useState(template?.active ?? true);
  const [components, setComponents] = useState<SalaryComponentDto[]>(
    template?.components ?? start?.components ?? [],
  );
  const [editing, setEditing] = useState<SalaryComponentDto | 'new' | null>(null);
  const [ctcText, setCtcText] = useState('3,00,000');
  const [error, setError] = useState<string | null>(null);
  const [reapplyOpen, setReapplyOpen] = useState(false);
  const ctc = parseCtc(ctcText);
  const preview = useSalaryPreview(
    components.length && ctc !== null ? { components, ctcAnnual: ctc } : null,
  );
  const dirty = useMemo(
    () =>
      !template ||
      name !== template.name ||
      (description || null) !== template.description ||
      active !== template.active ||
      JSON.stringify(components) !== JSON.stringify(template.components),
    [template, name, description, active, components],
  );

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function remove(c: SalaryComponentDto) {
    const users = dependents(c.code, components);
    if (users.length)
      return setError(`${c.name} is used by ${users.join(', ')}. Change those first.`);
    setError(null);
    setComponents((cs) => cs.filter((x) => x.code !== c.code));
  }

  function submit() {
    setError(null);
    if (!name.trim()) return setError('Give the template a name.');
    save.mutate(
      { name: name.trim(), description: description.trim() || null, components, active },
      {
        onSuccess: (t) => {
          toast.success('Template saved');
          onSaved(t);
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onClose}>
          ← All templates
        </Button>
        <div className="flex gap-2">
          {template && canReapply && template.employeeCount > 0 && (
            <Button
              variant="outline"
              disabled={dirty}
              title={dirty ? 'Save first' : undefined}
              onClick={() => setReapplyOpen(true)}
            >
              <RefreshCw /> Re-apply to employees
            </Button>
          )}
          <Button onClick={submit} disabled={save.isPending || !dirty}>
            {save.isPending ? 'Saving…' : 'Save template'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="bg-card space-y-4 rounded-xl border p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-name">Name</Label>
              <Input
                id="tpl-name"
                maxLength={80}
                value={name}
                placeholder="Staff standard"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-desc">Description (optional)</Label>
              <Input
                id="tpl-desc"
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          {template && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={active} onCheckedChange={setActive} /> In use (off: archived, no new
              salaries on it)
            </label>
          )}
          <ComponentList components={components} onEdit={(c) => setEditing(c)} onRemove={remove} />
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus /> Add component
          </Button>
          {template && template.employeeCount > 0 && (
            <p className="text-muted-foreground text-xs">
              Changing the formula does not change salaries already saved. Re-apply it to bring
              employees onto the new rules.
            </p>
          )}
          {error && (
            <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
              {error}
            </p>
          )}
        </section>

        <aside className="bg-card space-y-3 rounded-xl border p-4 lg:sticky lg:top-4 lg:self-start">
          <div className="space-y-1.5">
            <Label htmlFor="tpl-ctc">Try it: CTC a year</Label>
            <Input
              id="tpl-ctc"
              inputMode="decimal"
              className="tabular"
              value={ctcText}
              onChange={(e) => setCtcText(e.target.value)}
              placeholder="3,00,000 or 4.5L"
            />
            {ctc !== null && (
              <p className="text-muted-foreground text-xs">
                {formatINR(ctc)} a year · {formatINR(ctc / 12)} a month
              </p>
            )}
          </div>
          {preview.isError ? (
            <p className="text-danger text-sm">{message(preview.error)}</p>
          ) : preview.data ? (
            <BreakdownTable breakdown={preview.data} dim={preview.isFetching} />
          ) : (
            <Skeleton className="h-48 w-full" />
          )}
        </aside>
      </div>

      {editing && (
        <ComponentDialog
          initial={editing === 'new' ? null : editing}
          all={components}
          onClose={() => setEditing(null)}
          onSave={(c) => {
            setComponents((cs) =>
              editing === 'new' ? [...cs, c] : cs.map((x) => (x.code === c.code ? c : x)),
            );
            setEditing(null);
          }}
        />
      )}
      {reapplyOpen && template && (
        <ReapplyDialog template={template} onClose={() => setReapplyOpen(false)} />
      )}
    </div>
  );
}

function ReapplyDialog({
  template,
  onClose,
}: {
  template: SalaryTemplateDto;
  onClose: () => void;
}) {
  const apply = useReapply(template.id);
  const [from, setFrom] = useState(businessDate());
  const preview = useReapplyPreview(template.id, from);
  const result = preview.data ?? null;

  const changed = result?.rows.filter((r) => r.changed).length ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && !apply.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Re-apply {template.name}</DialogTitle>
          <DialogDescription>
            Each person keeps their CTC and personal rules; the split is worked out again with this
            template and the statutory values of the date. Earlier months are not touched.
          </DialogDescription>
        </DialogHeader>
        <div className="max-w-48 space-y-1.5">
          <Label htmlFor="reapply-from">From</Label>
          <Input
            id="reapply-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        {preview.isPending && <Skeleton className="h-32 w-full" />}
        {preview.isError && <p className="text-danger text-sm">{message(preview.error)}</p>}
        {result && (
          <table className="data-table w-full text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-left text-xs">
                <th className="py-1.5 font-medium">Person</th>
                <th className="py-1.5 text-right font-medium">Take-home now</th>
                <th className="py-1.5 text-right font-medium">After</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-muted-foreground py-3">
                    Nobody is on this template on that date.
                  </td>
                </tr>
              )}
              {result.rows.map((r) => (
                <tr key={r.userId} className="border-b last:border-0">
                  <td className="py-1.5">
                    {r.name}
                    {r.problem && (
                      <span className="text-danger block text-xs">{r.problem} — left as it is</span>
                    )}
                    {!r.problem && !r.changed && (
                      <span className="text-muted-foreground block text-xs">No change</span>
                    )}
                  </td>
                  <td className="tabular py-1.5 text-right">{rupeesOf(r.before.net)}</td>
                  <td className="tabular py-1.5 text-right">
                    {r.after ? (
                      <span className={r.after.net !== r.before.net ? 'font-semibold' : undefined}>
                        {rupeesOf(r.after.net)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={apply.isPending}>
            Cancel
          </Button>
          <Button
            disabled={!changed || apply.isPending}
            onClick={() =>
              apply.mutate(from, {
                onSuccess: (r) => {
                  toast.success(
                    `Re-applied to ${r.applied} ${r.applied === 1 ? 'person' : 'people'}`,
                  );
                  onClose();
                },
                onError: (e) => toast.error(message(e)),
              })
            }
          >
            {apply.isPending
              ? 'Applying…'
              : `Re-apply to ${changed} ${changed === 1 ? 'person' : 'people'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
