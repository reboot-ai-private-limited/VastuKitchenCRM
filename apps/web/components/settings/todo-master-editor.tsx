'use client';

import {
  DEFAULT_PROJECT_TYPE_ID,
  STAFF_ROLES,
  type ProjectTypeDto,
  todoMasterSchema,
  type MasterTodoDto,
  type TodoMasterDto,
  statusesFor,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useStaffUsers } from '@/lib/api/projects';
import { useProjectTypes } from '@/lib/api/project-types';
import { useSaveTodoMaster, useTodoMaster } from '@/lib/api/todos';
import { ROLE_LABEL } from '@/lib/hr';
import { addAtEnd, addParallel, insertBetween, removeTodo } from '@/lib/todo-flow';
import { cn } from '@/lib/utils';
import { TodoFlow } from './todo-flow';

const SELECT = 'border-input bg-card h-9 w-full min-w-0 rounded-md border px-2 text-sm';

/** The locked to-dos every project is given: what, who, when, and what each one waits for. */
export function TodoMasterEditor() {
  const types = useProjectTypes();
  const [typeId, setTypeId] = useState(DEFAULT_PROJECT_TYPE_ID);
  const q = useTodoMaster(typeId);
  if (types.isError) return <ErrorState error={types.error} onRetry={() => types.refetch()} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data || !types.data) return <Skeleton className="h-40 w-full rounded-xl" />;
  const current = types.data.find((t) => t.id === typeId) ?? types.data[0];
  return (
    <div className="space-y-3">
      <ProjectTypeBar types={types.data} typeId={typeId} onPick={setTypeId} />
      <Editor key={typeId} saved={q.data} typeId={typeId} typeName={current?.name ?? ''} />
    </div>
  );
}

/** Kitchen, wardrobe, TV unit …: pick which type's list to edit. Types themselves are in Settings → Project types. */
function ProjectTypeBar({
  types,
  typeId,
  onPick,
}: {
  types: ProjectTypeDto[];
  typeId: string;
  onPick: (id: string) => void;
}) {
  const live = types.filter((t) => !t.archived || t.id === typeId);
  return (
    <div className="bg-card shadow-card flex flex-wrap items-center gap-2 rounded-xl border p-3">
      <span className="text-sm font-semibold">Project type</span>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Project type">
        {live.map((t) => (
          <Button
            key={t.id}
            role="tab"
            aria-selected={t.id === typeId}
            size="sm"
            variant={t.id === typeId ? 'default' : 'outline'}
            onClick={() => onPick(t.id)}
          >
            {t.name}
            {t.archived ? ' (archived)' : ''}
          </Button>
        ))}
      </div>
      <span className="text-muted-foreground ml-auto text-xs">
        Add or rename types in Settings → Project types.
      </span>
    </div>
  );
}

function Editor({ saved, typeId, typeName }: { saved: TodoMasterDto; typeId: string; typeName: string }) {
  const [draft, setDraft] = useState(saved);
  const save = useSaveTodoMaster(typeId);
  const staff = useStaffUsers(true).data?.items ?? [];
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Unsaved edits must not vanish with a reload.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (key: string, patch: Partial<MasterTodoDto>) =>
    setDraft((d) => ({
      ...d,
      items: d.items.map((i) => (i.key === key ? { ...i, ...patch } : i)),
    }));
  /** Adds a card through one of the flow rules and opens it for naming. */
  const addWith = (rule: (items: MasterTodoDto[], key: string) => MasterTodoDto[]) => {
    const key = `CUSTOM_${Date.now()}`;
    setDraft((d) => ({ ...d, items: rule(d.items, key) }));
    setOpenKey(key);
  };
  const remove = (key: string) => {
    setOpenKey(null);
    setDraft((d) => ({ ...d, items: removeTodo(d.items, key) }));
  };
  const checked = todoMasterSchema.safeParse(draft);
  const problem = checked.success ? null : checked.error.issues[0]?.message;
  const i = draft.items.find((x) => x.key === openKey);
  const stages = [...new Set(draft.items.flatMap((x) => (x.stage ? [x.stage] : [])))];

  return (
    <section aria-labelledby="todo-master-title" className="bg-card shadow-card rounded-xl border">
      <div className="bg-muted/70 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-t-xl border-b px-4 py-2.5">
        <h2 id="todo-master-title" className="text-sm font-semibold">
          {typeName} to-do list
        </h2>
        <span className="text-muted-foreground text-xs">{draft.items.length} to-dos</span>
        <label className="ml-auto flex items-center gap-2 text-sm">
          Add to every new project
          <Switch
            checked={draft.autoCreate}
            onCheckedChange={(c) => setDraft((d) => ({ ...d, autoCreate: c }))}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Keep other to-do files in Docs
          <Switch
            checked={draft.otherFilesInDocs ?? true}
            onCheckedChange={(c) => setDraft((d) => ({ ...d, otherFilesInDocs: c }))}
          />
        </label>
      </div>
      <p className="text-muted-foreground border-b px-4 py-2 text-xs">
        Locked to-dos each project is given. Changes here do not touch projects that already have
        them. Click a card to edit it; use + on a string to insert a step.
      </p>

      <div className="overflow-x-auto p-4">
        <TodoFlow
          items={draft.items}
          selected={openKey}
          onSelect={setOpenKey}
          onInsert={(edge) => {
            addWith((items, key) => insertBetween(items, edge, key));
            toast.info(`Added before ${draft.items.find((x) => x.key === edge.to)?.title}`);
          }}
          onParallel={(sibling) => addWith((items, key) => addParallel(items, sibling, key))}
        />
      </div>

      <Sheet open={!!i} onOpenChange={(o) => !o && setOpenKey(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{i?.title || 'To-do'}</SheetTitle>
          </SheetHeader>
          {i && (
            <div className="grid gap-4 px-4 pb-6 text-sm">
              <Field label="Name">
                <Input
                  value={i.title}
                  maxLength={200}
                  onChange={(e) => change(i.key, { title: e.target.value })}
                />
              </Field>
              <Field label="Team">
                <select
                  className={SELECT}
                  value={i.team}
                  onChange={(e) => change(i.key, { team: e.target.value as MasterTodoDto['team'] })}
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={i.needsFile}
                  onCheckedChange={(c) => change(i.key, { needsFile: c === true })}
                />
                <span>
                  Needs a file before it can be marked done
                  <span className="text-muted-foreground block text-xs">
                    Someone still taps Mark done; an upload never finishes it.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={i.money}
                  onCheckedChange={(c) =>
                    change(i.key, { money: c === true, paymentPercent: c === true ? (i.paymentPercent ?? 100) : null })
                  }
                />
                <span>
                  Money: needs a share of the order value received
                  <span className="text-muted-foreground block text-xs">
                    Can be marked done once that share is in. Hidden from people who can’t see payments.
                  </span>
                </span>
              </label>
              {i.money && (
                <Field label="Share of order value to receive (%)">
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={i.paymentPercent ?? 100}
                    onChange={(e) =>
                      change(i.key, { paymentPercent: Number(e.target.value) || null })
                    }
                  />
                                  </Field>
              )}
              <Field label="Assign to">
                <select
                  className={SELECT}
                  value={i.assign === 'PERSON' ? `P:${i.personId ?? ''}` : i.assign}
                  onChange={(e) => {
                    const v = e.target.value;
                    change(
                      i.key,
                      v.startsWith('P:')
                        ? { assign: 'PERSON', personId: v.slice(2) }
                        : { assign: v as 'NONE' | 'TEAM' | 'LEAD', personId: null },
                    );
                  }}
                >
                  <option value="TEAM">Everyone in this to-do’s team</option>
                  <option value="LEAD">Team lead of this to-do’s team</option>
                  <option value="NONE">Nobody (Admin hands it out)</option>
                  <optgroup label="One person">
                    {staff.map((u) => (
                      <option key={u.id} value={`P:${u.id}`}>
                        {u.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </Field>
              <Field label="Due (days, blank for none)">
                <span className="flex gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    aria-label="Days"
                    className="w-20 shrink-0"
                    value={i.dueDays ?? ''}
                    onChange={(e) =>
                      change(i.key, {
                        dueDays: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  />
                  <select
                    aria-label="Days counted from"
                    className={SELECT}
                    value={i.dueFrom}
                    onChange={(e) =>
                      change(i.key, { dueFrom: e.target.value as MasterTodoDto['dueFrom'] })
                    }
                  >
                    <option value="OPEN">after it opens</option>
                    <option value="START">after the project starts</option>
                  </select>
                </span>
              </Field>

              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold">Waits for</legend>
                <div className="flex flex-wrap gap-1.5">
                  {draft.items
                    .filter((x) => x.key !== i.key)
                    .map((x) => {
                      const on = i.waitsFor.includes(x.key);
                      return (
                        <button
                          key={x.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            change(i.key, {
                              waitsFor: on
                                ? i.waitsFor.filter((k) => k !== x.key)
                                : [...i.waitsFor, x.key],
                            })
                          }
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-xs',
                            on
                              ? 'border-primary bg-primary-soft text-primary font-medium'
                              : 'bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {x.title}
                        </button>
                      );
                    })}
                </div>
              </fieldset>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={i.boq === true}
                  onCheckedChange={(c) =>
                    setDraft((d) => ({
                      ...d,
                      // Only one step holds the BOQ.
                      items: d.items.map((x) => ({ ...x, boq: c === true && x.key === i.key ? true : undefined })),
                    }))
                  }
                />
                <span>
                  Holds the project’s BOQ
                  <span className="text-muted-foreground block text-xs">
                    The products list opens here. It can’t be marked done with no products, and marking it done locks the list.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={i.measurement === true}
                  onCheckedChange={(c) =>
                    setDraft((d) => ({
                      ...d,
                      // Only one step holds the measurements.
                      items: d.items.map((x) => ({ ...x, measurement: c === true && x.key === i.key ? true : undefined })),
                    }))
                  }
                />
                <span>
                  Holds the site measurements
                  <span className="text-muted-foreground block text-xs">
                    Several can be added. Marking one Final is what completes the step.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={i.dispatch === true}
                  onCheckedChange={(c) =>
                    setDraft((d) => ({
                      ...d,
                      // Only one step is the Dispatch step.
                      items: d.items.map((x) => ({ ...x, dispatch: c === true && x.key === i.key ? true : undefined })),
                    }))
                  }
                />
                <span>
                  This is the Dispatch step
                  <span className="text-muted-foreground block text-xs">
                    Gate passes wait for it to open, and the project’s deliveries show inside it.
                  </span>
                </span>
              </label>

              <Field label="Group">
                <Input
                  list="master-stages"
                  value={i.stage ?? ''}
                  maxLength={40}
                  placeholder="e.g. Production"
                  onChange={(e) => change(i.key, { stage: e.target.value.trim() === '' ? undefined : e.target.value })}
                />
                <datalist id="master-stages">
                  {stages.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <span className="text-muted-foreground mt-1 block text-xs">
                  Groups steps and shows progress on the project (Design, BOQ, Production …).
                </span>
              </Field>
              {stages.filter((s) => s !== i.stage).length > 0 && (
                <fieldset>
                  <legend className="mb-1.5 text-xs font-semibold">Waits for a whole group</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {stages
                      .filter((s) => s !== i.stage)
                      .map((s) => {
                        const on = (i.waitsForStages ?? []).includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                              const cur = i.waitsForStages ?? [];
                              const next = on ? cur.filter((x) => x !== s) : [...cur, s];
                              change(i.key, { waitsForStages: next.length ? next : undefined });
                            }}
                            className={cn(
                              'rounded-full border px-2.5 py-1 text-xs',
                              on
                                ? 'border-primary bg-primary-soft text-primary font-medium'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            All of {s}
                          </button>
                        );
                      })}
                  </div>
                </fieldset>
              )}

              <label className="block space-y-1">
                <span className="text-muted-foreground text-xs">
                  Statuses, separated by commas. The first is the start; the last means done.
                </span>
                <Input
                  key={statusesFor(i.key, i.statuses).join()}
                  defaultValue={statusesFor(i.key, i.statuses).join(', ')}
                  placeholder="None"
                  onBlur={(e) =>
                    change(i.key, {
                      statuses: [
                        ...new Set(
                          e.target.value
                            .split(',')
                            .map((x) => x.trim().slice(0, 40))
                            .filter(Boolean),
                        ),
                      ].slice(0, 10),
                    })
                  }
                />
              </label>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={i.highImpact}
                    onCheckedChange={(c) => change(i.key, { highImpact: c === true })}
                  />
                  High impact
                </label>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={i.keepInDocs ?? true}
                    onCheckedChange={(c) => change(i.key, { keepInDocs: c === true })}
                  />
                  Keep its files in Docs
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-danger ml-auto"
                  onClick={() => remove(i.key)}
                >
                  <Trash2 /> Remove
                </Button>
              </div>
            </div>
          )}
          {i && (
            <div className="px-4 pb-6">
              <p className="text-muted-foreground mb-2 text-xs">
                {problem ?? 'Close this panel, then press “Save to-do list”.'}
              </p>
              <Button size="sm" onClick={() => setOpenKey(null)}>
                Done
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <div className="bg-card sticky bottom-0 flex flex-wrap items-center gap-2 rounded-b-xl border-t px-4 py-3">
        <Button variant="outline" size="sm" onClick={() => addWith(addAtEnd)}>
          <Plus /> Add to-do
        </Button>
        <span
          className={cn('ml-auto text-xs', problem ? 'text-danger' : 'text-muted-foreground')}
          role={problem ? 'alert' : undefined}
        >
          {problem ?? (dirty ? 'Unsaved changes to the list' : '')}
        </span>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(saved)}>
            Discard
          </Button>
        )}
        <Button
          size="sm"
          disabled={!dirty || !!problem || save.isPending}
          onClick={() =>
            save.mutate(draft, {
              onSuccess: () => toast.success('To-do list saved'),
              onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.'),
            })
          }
        >
          {save.isPending ? 'Saving…' : 'Save to-do list'}
        </Button>
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold">{label}</span>
      <span className="block">{children}</span>
    </label>
  );
}
