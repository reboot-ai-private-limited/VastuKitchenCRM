'use client';

import type { ProjectDto, TodoDto } from '@vastu/contracts';
import { ListChecks, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Requirements } from '@/components/operations/requirements';
import { RequirementDialog } from '@/components/operations/ops-dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  const [mine, setMine] = useState(false);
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
  // The design to-do comes with every project; the rest of the list may still be missing.
  const planned = everything.some((t) => t.system && !t.system.approvesDesign);
  const production = everything.filter((t) => t.system);
  // Extra requirements are to-dos like any other, marked on the card.
  const shown = all.filter((t) => inTab(t, tab));
  const groups = [
    { label: 'Ready', items: shown.filter((t) => !t.completed && !t.system?.locked) },
    { label: 'Waiting', items: shown.filter((t) => !t.completed && t.system?.locked) },
    { label: 'Done', items: shown.filter((t) => t.completed) },
  ].filter((g) => g.items.length > 0);
  const current = everything.find((t) => t.id === open);
  // Progress by stage, in the order the stages first appear in the list.
  const stageProgress = production.reduce<{ stage: string; done: number; total: number }[]>((acc, t) => {
    const stage = t.system?.stage;
    if (!stage) return acc;
    const row = acc.find((r) => r.stage === stage) ?? acc[acc.push({ stage, done: 0, total: 0 }) - 1]!;
    row.total += 1;
    if (t.completed) row.done += 1;
    return acc;
  }, []);
  // Run by hand in Production: it has to be moved, not given a second set of to-dos.
  const byHand = job.data?.fromTodos === false;
  const isAdmin = user?.role === 'ADMIN';

  async function add(e: { preventDefault: () => void }) {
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
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={mine} onCheckedChange={(v) => setMine(v === true)} />
          Assigned to me
        </label>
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

      {tab !== 'production' && !closed && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Add a to-do"
            placeholder="Add a to-do…"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            className="min-w-48 flex-1"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" disabled={adding}>
                <Plus /> Add
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={title.trim() === ''} onSelect={(e) => void add(e)}>
                To-do
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setExtra(true)}>Extra requirement</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </form>
      )}

      {stageProgress.length > 1 && tab !== 'other' && (
        <ol aria-label="Progress by stage" className="flex flex-wrap gap-1.5 text-xs">
          {stageProgress.map((s) => (
            <li
              key={s.stage}
              className={cn(
                'rounded-full border px-2.5 py-1',
                s.done === s.total ? 'border-success bg-success-soft text-success' : 'bg-card text-muted-foreground',
              )}
            >
              {s.stage} <span className="tabular font-medium">{s.done}/{s.total}</span>
            </li>
          ))}
        </ol>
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
      ) : groups.length === 0 ? (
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
                    <TodoCard key={t.id} todo={t} onOpen={() => setOpen(t.id)} />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      {extra && (
        <ExtraDialog
          listId={async () =>
            lists.data?.find((l) => l.name !== 'Project plan')?.id ??
            (await createList.mutateAsync('To-dos')).id
          }
          initialTitle={title.trim()}
          onClose={() => setExtra(false)}
          onCreated={(id) => {
            setTitle('');
            setOpen(id);
          }}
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
        {/* The drawer has its own close button; the data-[side] prefix beats the sheet's default width. */}
        <SheetContent
          side="right"
          showCloseButton={false}
          className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:w-1/2 data-[side=right]:sm:max-w-none data-[side=right]:sm:min-w-[40rem]"
        >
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
