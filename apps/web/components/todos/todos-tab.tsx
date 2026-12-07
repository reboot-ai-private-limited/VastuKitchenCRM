'use client';

import type { ProjectDto, TodoDto } from '@vastu/contracts';
import { ListChecks, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { ValueHistory } from '@/components/operations/value-history';
import { Requirements } from '@/components/operations/requirements';
import { RequirementDialog } from '@/components/operations/ops-dialogs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useOpsJob } from '@/lib/api/operations';
import {
  useAddMasterTodos,
  useAdoptProduction,
  useCreateList,
  useCreateTodo,
  useProjectTodos,
  useTodoLists,
} from '@/lib/api/todos';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { ExtraDialog } from './extra-dialog';
import { TodoCard } from './todo-card';
import { TodoDetail } from './todo-drawer';

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'production', label: 'Production' },
  { id: 'other', label: 'Other' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const inTab = (t: TodoDto, tab: Tab) =>
  tab === 'all' || (tab === 'production') === (t.system !== null);

const fail = (e: unknown, fallback: string) =>
  toast.error(e instanceof ApiError ? e.message : fallback);

/**
 * The project's to-dos as cards: what is ready, what is waiting and what is done. Clicking a card
 * opens it at the side. `todoId` + `onTodoChange` keep the open one in the URL for deep links.
 */
export function TodosTab({
  projectId,
  closed,
  members,
  todoId,
  onTodoChange,
}: {
  projectId: string;
  closed?: boolean;
  members: ProjectDto['members'];
  todoId?: string | null;
  onTodoChange?: (id: string | null) => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('all');
  const [mine, setMine] = useState(true);
  const [showDone, setShowDone] = useState(true);
  const [title, setTitle] = useState('');
  const [extra, setExtra] = useState(false);
  const [localOpen, setLocalOpen] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  const open = todoId !== undefined ? todoId : localOpen;
  const setOpen = onTodoChange ?? setLocalOpen;

  const lists = useTodoLists(projectId);
  const todos = useProjectTodos(projectId, false);
  const job = useOpsJob(projectId);
  const createList = useCreateList(projectId);
  const create = useCreateTodo();
  const addMaster = useAddMasterTodos(projectId);
  const adopt = useAdoptProduction(projectId);
  const adding = createList.isPending || create.isPending;

  const everything = todos.data ?? [];
  const all = mine
    ? everything.filter((t) => t.assignees.some((a) => a.id === user?.id))
    : everything;
  const planned = everything.some((t) => t.system);
  const production = everything.filter((t) => t.system);
  // Extra requirements have their own section.
  const extras = all.filter((t) => t.siteRequirement);
  const shown = all.filter((t) => !t.siteRequirement && inTab(t, tab));
  const groups = [
    { label: 'Ready', items: shown.filter((t) => !t.completed && !t.system?.locked) },
    { label: 'Waiting', items: shown.filter((t) => !t.completed && t.system?.locked) },
    { label: 'Done', items: shown.filter((t) => t.completed) },
  ].filter((g) => g.items.length > 0);
  const current = everything.find((t) => t.id === open);
  // Run by hand in Production: it has to be moved, not given a second set of to-dos.
  const byHand = job.data?.fromTodos === false;
  const isAdmin = user?.role === 'ADMIN';

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t || adding) return;
    try {
      const listId =
        lists.data?.find((l) => l.name !== 'Project plan')?.id ??
        (await createList.mutateAsync('To-dos')).id;
      await create.mutateAsync({ listId, title: t });
      setTitle('');
    } catch (er) {
      fail(er, 'Couldn’t add the to-do.');
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <div role="tablist" aria-label="Which to-dos" className="bg-secondary rounded-lg p-0.5">
          {TABS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => setTab(x.id)}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium',
                tab === x.id ? 'bg-card shadow-card' : 'text-muted-foreground',
              )}
            >
              {x.label}
              {x.id === 'production' && production.length > 0 && (
                <span className="tabular ml-1.5 text-xs">
                  {production.filter((t) => t.completed).length}/{production.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <Button
          variant={mine ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={mine}
          onClick={() => setMine((m) => !m)}
        >
          Assigned to me
        </Button>
        {isAdmin && !closed && !planned && todos.isSuccess && !job.isPending && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            disabled={addMaster.isPending || adopt.isPending}
            onClick={() =>
              (byHand ? adopt : addMaster).mutate(undefined, {
                onError: (e) => fail(e, 'Couldn’t add the production to-dos.'),
              })
            }
          >
            <ListChecks /> {byHand ? 'Move to to-dos' : 'Add production to-dos'}
          </Button>
        )}
      </div>

      {tab !== 'production' && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Add a to-do"
            placeholder="Add a to-do…"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Button type="submit" disabled={title.trim() === '' || adding}>
            <Plus /> Add
          </Button>
          <Button type="button" variant="outline" onClick={() => setExtra(true)}>
            <Plus /> Extra requirement
          </Button>
        </form>
      )}

      {todos.isPending || lists.isPending ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-hidden>
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : todos.isError || lists.isError ? (
        <ErrorState
          error={todos.error ?? lists.error}
          onRetry={() => {
            void todos.refetch();
            void lists.refetch();
          }}
        />
      ) : groups.length === 0 && (extras.length === 0 || tab === 'production') ? (
        <div className="rounded-xl border">
          <EmptyState
            icon={ListChecks}
            title={mine ? 'Nothing assigned to you' : 'No to-dos here yet'}
          />
          {mine && (
            <div className="flex justify-center pb-4">
              <Button variant="outline" size="sm" onClick={() => setMine(false)}>
                Show all to-dos
              </Button>
            </div>
          )}
        </div>
      ) : (
        groups.map((g) => {
          const folded = g.label === 'Done' && !showDone;
          return (
            <section key={g.label} aria-label={g.label} className="space-y-2">
              <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                {g.label === 'Done' ? (
                  <button type="button" onClick={() => setShowDone((v) => !v)}>
                    Done ({g.items.length}) {folded ? '▸' : '▾'}
                  </button>
                ) : (
                  `${g.label} (${g.items.length})`
                )}
              </h3>
              {!folded && (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {g.items.map((t) => (
                    <TodoCard
                      key={t.id}
                      todo={t}
                      onOpen={() => setOpen(t.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      {tab !== 'production' && extras.length > 0 && (
        <section aria-label="Extra requirements" className="space-y-2">
          <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
            Extra requirements ({extras.filter((t) => !t.completed).length} open)
          </h3>
          <p className="text-muted-foreground text-xs">
            Anything more the site needs. Handover waits until all are done.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {extras.map((t) => (
              <TodoCard
                key={t.id}
                todo={t}
                onOpen={() => setOpen(t.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {tab !== 'production' && <ValueHistory projectId={projectId} />}

      {extra && (
        <ExtraDialog
          listId={async () =>
            lists.data?.find((l) => l.name !== 'Project plan')?.id ??
            (await createList.mutateAsync('To-dos')).id
          }
          onClose={() => setExtra(false)}
          onCreated={(id) => setOpen(id)}
        />
      )}

      {/* Requirements raised the old way (or from the phone app) still need resolving. */}
      {tab !== 'production' && job.data?.fromTodos && job.data.requirements.length > 0 && (
        <>
          <Requirements job={job.data} onRaise={() => setRaising(true)} />
          {raising && <RequirementDialog projectId={projectId} onClose={() => setRaising(false)} />}
        </>
      )}

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader className="sr-only">
            <SheetTitle>{current?.title ?? 'To-do'}</SheetTitle>
          </SheetHeader>
          {open && (
            <TodoDetail
              todoId={open}
              initial={current}
              projectId={projectId}
              members={members}
              onClose={() => setOpen(null)}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
