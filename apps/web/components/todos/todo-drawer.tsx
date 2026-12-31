'use client';

import type { ImageDto, ProjectDto, TodoCommentDto, TodoDto } from '@vastu/contracts';
import { MAX_TODO_IMAGES } from '@vastu/contracts';
import { Check, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PhotoAttach, PhotoGrid } from '@/components/projects/photos';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useImageUploader } from '@/hooks/use-image-uploader';
import { ApiError } from '@/lib/api/client';
import {
  useCreateTodoComment,
  useDeleteTodo,
  useDeleteTodoComment,
  useTodo,
  useTodoCandidates,
  useToggleTodo,
  useUpdateTodo,
} from '@/lib/api/todos';
import { SalesBrief, EarlierWork } from '@/components/projects/sales-brief';
import { useProject } from '@/lib/api/projects';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/hr';
import { formatDate, initials, relativeAge } from '@/lib/format';
import { RowTime } from '@/components/projects/feed-rows';
import { cn } from '@/lib/utils';
import { MAX_IMAGES_PER_COMMENT } from '@/lib/upload';
import { DueBadge } from './todo-bits';
import { useDesignApproval, useUndeliveredCheck } from './design-approval';
import { DayMarker, TodoHistoryLine, useTodoStream } from './todo-history';
import { BoqPanel } from './boq-panel';
import { ReviewPanel } from '@/components/projects/review-panel';
import { MeasurementPanel } from './measurement-panel';
import { GatePassSection } from '@/components/gatepass/gate-pass-panel';
import { OrderStatusSection } from '@/components/inventory/order-status';
import { useProjectOrderStatus } from '@/lib/api/inventory';
import { TodoSystem } from './todo-system';

type Member = ProjectDto['members'][number];
const fail = (e: unknown, fallback: string) =>
  toast.error(e instanceof ApiError ? e.message : fallback);
const asInput = (i: ImageDto) => ({
  publicId: i.publicId,
  ...(i.width ? { width: i.width } : {}),
  ...(i.height ? { height: i.height } : {}),
});

/**
 * A to-do opened in place: edit, discuss, complete. Rendered by the list where the row was, so there is
 * no side panel and no page change. `onClose` collapses it (and is also called after a delete).
 */
export function TodoDetail({
  todoId,
  projectId,
  members,
  onClose,
  initial,
}: {
  todoId: string;
  projectId: string;
  members: Member[];
  onClose: () => void;
  initial?: TodoDto;
}) {
  const q = useTodo(todoId);
  const todo = q.data ?? (initial && initial.id === todoId ? initial : undefined);
  if (q.isError && !todo) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!todo)
    return (
      <div className="space-y-3 p-4" aria-hidden>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  // Keyed by id so another to-do never inherits this one's half-typed form.
  return (
    <Body key={todo.id} todo={todo} projectId={projectId} members={members} onClose={onClose} />
  );
}

function Body({
  todo,
  projectId,
  members,
  onClose,
}: {
  todo: TodoDto;
  projectId: string;
  members: Member[];
  onClose: () => void;
}) {
  const { user } = useAuth();
  const update = useUpdateTodo(todo.id);
  const toggle = useToggleTodo();
  const approval = useDesignApproval();
  const orders = useProjectOrderStatus(todo.projectId, !!todo.system?.gatePass);
  const undelivered = useUndeliveredCheck(!!orders.data?.outstanding);
  const remove = useDeleteTodo();
  const [title, setTitle] = useState(todo.title);
  const [notes, setNotes] = useState(todo.notes ?? '');
  const [due, setDue] = useState(todo.dueOn ?? '');
  const [assignees, setAssignees] = useState<string[]>(todo.assignees.map((a) => a.id));
  const [notify, setNotify] = useState<string[]>(todo.notifyOnDone.map((a) => a.id));
  const [kept, setKept] = useState<ImageDto[]>(todo.images);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dueReason, setDueReason] = useState('');
  const project = useProject(projectId);
  const closed = project.data?.stage === 'CLOSED';
  const candidates = useTodoCandidates(todo.id);
  // Waiting and payment to-dos are not ticked by hand; a file to-do needs its file first.
  const s = todo.system;
  const canTick =
    !!todo.completed ||
    (!s?.locked &&
      // Completed by marking a measurement Final.
      !s?.measurement &&
      s?.paymentPercent == null &&
      !(s?.needsFile && todo.files.length + todo.images.length === 0));
  const needsReason = !!todo.system && !!todo.dueOn && due !== todo.dueOn;
  const up = useImageUploader(projectId, Math.max(0, MAX_TODO_IMAGES - kept.length));

  const saved = JSON.stringify([
    todo.title,
    todo.notes ?? '',
    todo.dueOn ?? '',
    todo.assignees.map((a) => a.id),
    todo.notifyOnDone.map((a) => a.id),
    todo.images.map((i) => i.publicId),
  ]);
  const now = JSON.stringify([title, notes, due, assignees, notify, kept.map((i) => i.publicId)]);
  const dirty = saved !== now || up.images.length > 0;
  const pick = (list: string[], set: (v: string[]) => void, id: string, on: boolean) =>
    set(on ? [...list, id] : list.filter((x) => x !== id));

  function save() {
    setError(null);
    update.mutate(
      {
        title: title.trim(),
        notes: notes.trim() || null,
        dueOn: due || null,
        ...(needsReason ? { dueReason: dueReason.trim() } : {}),
        assigneeIds: assignees,
        notifyOnDoneIds: notify,
        images: [...kept.map(asInput), ...up.images],
      },
      {
        onSuccess: (t) => {
          setKept(t.images);
          up.reset();
          setDueReason('');
          // Saving may have added someone to the project team.
          void project.refetch();
          void candidates.refetch();
          toast.success('To-do saved');
        },
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : 'Couldn’t save. Please try again.'),
      },
    );
  }

  return (
    <div className="flex min-h-full flex-col gap-5 p-4 pb-0">
      {approval.dialog}
      {undelivered.dialog}
      <div className="bg-popover sticky top-0 z-10 -mx-4 -mt-4 flex items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <Input
            id="td-title"
            aria-label="Title"
            value={title}
            maxLength={200}
            readOnly={!!todo.system || closed}
            aria-invalid={title.trim() === ''}
            onChange={(e) => setTitle(e.target.value)}
            className="focus-visible:border-input h-auto border-transparent bg-transparent px-1 py-0.5 text-xl font-semibold shadow-none"
          />
          <p className="text-muted-foreground px-1 text-xs">
            {todo.createdBy && `Added by ${todo.createdBy.name} on ${formatDate(todo.createdAt)}`}
            {todo.completed && (
              <span className="text-success">
                {' '}
                · Done by {todo.completed.by.name} {relativeAge(todo.completed.at)}
              </span>
            )}
          </p>
        </div>
        {todo.canDelete && !closed && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Delete to-do"
            className="text-muted-foreground hover:text-danger"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close"
          className="text-muted-foreground"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>

      {s && project.data && <SalesBrief project={project.data} task />}
      {!!s?.prerequisiteIds?.length && (
        <EarlierWork projectId={projectId} ids={s.prerequisiteIds} />
      )}
      {closed && (
        <p className="bg-secondary text-muted-foreground rounded-md px-3 py-2 text-sm">
          This project is closed. Reopen it to change its to-dos.
        </p>
      )}
      {/* A disabled fieldset switches off every control inside it. */}
      <fieldset disabled={closed} className="min-w-0 space-y-6">
        <TodoSystem todo={todo} />
        {todo.system?.boq && <BoqPanel projectId={todo.projectId} />}
        {todo.system?.measurement && <MeasurementPanel todo={todo} />}
        {todo.system?.orderStatus && <OrderStatusSection projectId={todo.projectId} />}
        {todo.system?.gatePass && <GatePassSection projectId={todo.projectId} />}
        {todo.system?.handover && <ReviewPanel projectId={todo.projectId} />}

        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Row label="Assigned to">
            <PeopleRow
              members={members}
              chosen={assignees}
              empty="Nobody yet"
              others={(candidates.data ?? []).filter((c) => !members.some((m) => m.id === c.id))}
              onChange={(id, on) => pick(assignees, setAssignees, id, on)}
            />
          </Row>
          <Row label="Due on">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="td-due"
                aria-label="Due date"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                className="w-auto"
              />
              {due && (
                <Button variant="ghost" size="xs" onClick={() => setDue('')}>
                  <X /> Clear
                </Button>
              )}
              <DueBadge todo={todo} />
              {needsReason && (
                <Input
                  aria-label="Why is the date moving?"
                  placeholder="Why is the date moving?"
                  value={dueReason}
                  maxLength={500}
                  onChange={(e) => setDueReason(e.target.value)}
                />
              )}
            </div>
          </Row>
          <Row label="When done, notify">
            <PeopleRow
              members={members}
              chosen={notify}
              empty="Just the person who added it"
              onChange={(id, on) => pick(notify, setNotify, id, on)}
            />
          </Row>
          <Row label="Notes" wide>
            <Textarea
              aria-label="Notes"
              rows={3}
              value={notes}
              maxLength={5000}
              placeholder="Add notes…"
              onChange={(e) => setNotes(e.target.value)}
            />
          </Row>
          <Row label="Photos" wide>
            <div className="space-y-2">
              {kept.length > 0 && (
                <div className="space-y-2">
                  <PhotoGrid images={kept} />
                  <div className="flex flex-wrap gap-1.5">
                    {kept.map((i, n) => (
                      <Button
                        key={i.publicId}
                        variant="outline"
                        size="xs"
                        onClick={() => setKept(kept.filter((k) => k.publicId !== i.publicId))}
                      >
                        <X /> Remove photo {n + 1}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              <PhotoAttach
                items={up.items}
                problem={up.problem}
                max={Math.max(0, MAX_TODO_IMAGES - kept.length)}
                onAdd={up.add}
                onRemove={up.remove}
                onRetry={up.retry}
              />
            </div>
          </Row>
        </dl>

        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </fieldset>

      <Discussion todoId={todo.id} projectId={projectId} closed={closed} />

      {!closed && (
        <div className="bg-popover sticky bottom-0 z-10 -mx-4 mt-auto flex items-center justify-end gap-2 border-t px-4 py-3">
          <span className="text-muted-foreground mr-auto text-xs" aria-live="polite">
            {update.isPending ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <Button
            disabled={
              !dirty ||
              title.trim() === '' ||
              up.busy ||
              update.isPending ||
              (needsReason && dueReason.trim().length < 3)
            }
            onClick={save}
          >
            {update.isPending ? 'Saving…' : up.busy ? 'Uploading…' : 'Save'}
          </Button>
          {canTick && (
            <Button
              variant={todo.completed ? 'outline' : 'default'}
              className={cn(!todo.completed && 'bg-success hover:bg-success/90 text-white')}
              disabled={toggle.isPending || !user}
              onClick={() =>
                user &&
                undelivered.check(todo, !todo.completed, () =>
                  approval.guard(todo, !todo.completed, () =>
                    toggle.mutate(
                      { todo, done: !todo.completed, by: { id: user.id, name: user.name } },
                      { onError: (e) => fail(e, 'Couldn’t update the to-do.') },
                    ),
                  ),
                )
              }
            >
              {!todo.completed && <Check />}
              {todo.completed
                ? 'Reopen'
                : todo.system?.approvesDesign
                  ? 'Approve design'
                  : 'Mark done'}
            </Button>
          )}
        </div>
      )}

      <Dialog open={confirmDelete} onOpenChange={(o) => !remove.isPending && setConfirmDelete(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this to-do?</DialogTitle>
            <DialogDescription>It is removed with its photos and discussion.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmDelete(false)}
              disabled={remove.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(todo.id, {
                  onSuccess: () => {
                    toast.success('To-do deleted');
                    onClose();
                  },
                  onError: (e) => {
                    setConfirmDelete(false);
                    fail(e, 'Couldn’t delete.');
                  },
                })
              }
            >
              {remove.isPending ? 'Deleting…' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One label and its value, Basecamp style: the label is small and muted above on phones, beside on wider panels. */
function Row({
  label,
  wide,
  children,
}: {
  label: string;
  /** Takes the whole width of the two-column grid. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('space-y-1', wide && 'sm:col-span-2')}>
      <dt className="text-muted-foreground text-xs font-semibold">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** The chosen people as chips; a popover holds the checklist, so the panel stays short. */
function PeopleRow({
  members,
  chosen,
  empty,
  others = [],
  onChange,
}: {
  members: Member[];
  chosen: string[];
  empty: string;
  /** Not on the project yet; choosing one adds them when the to-do is saved. */
  others?: Array<{ id: string; name: string }>;
  onChange: (id: string, on: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const people = members.filter((m) => chosen.includes(m.id));
  const joining = others.filter((o) => chosen.includes(o.id));
  const addable = others.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  const label = (m: Member) => `${m.name} (${ROLE_LABEL[m.role] ?? m.role})`;
  const found = members.filter((m) => label(m).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="hover:bg-muted focus-visible:ring-ring flex min-h-9 w-full flex-wrap items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none focus-visible:ring-2"
        >
          {people.length + joining.length === 0 ? (
            <span className="text-muted-foreground">{empty}</span>
          ) : (
            people.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1.5">
                <Avatar className="size-6">
                  <AvatarFallback className="text-[0.5625rem]">{initials(m.name)}</AvatarFallback>
                </Avatar>
                {label(m)}
                {m.waiting && <WaitingTag />}
              </span>
            ))
          )}
          {joining.map((o) => (
            <span key={o.id} className="inline-flex items-center gap-1.5">
              <Avatar className="size-6">
                <AvatarFallback className="text-[0.5625rem]">{initials(o.name)}</AvatarFallback>
              </Avatar>
              {o.name}
            </span>
          ))}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-80 w-72 space-y-1 overflow-y-auto p-2">
        {members.length + others.length > 0 && (
          <Input
            aria-label="Search people"
            placeholder="Search name or team"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {members.length > 0 && found.length === 0 && (
          <p className="text-muted-foreground p-1 text-xs">Nobody on this project matches.</p>
        )}
        {members.length + others.length === 0 ? (
          <p className="text-muted-foreground p-1 text-xs">Add staff to the project team first.</p>
        ) : (
          found.map((m) => (
            <label
              key={m.id}
              className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm"
            >
              <Checkbox
                checked={chosen.includes(m.id)}
                onCheckedChange={(c) => onChange(m.id, c === true)}
              />
              <span className="min-w-0 flex-1">{label(m)}</span>
              {m.waiting && <WaitingTag />}
            </label>
          ))
        )}
        {addable.length > 0 && (
          <>
            <p className="text-muted-foreground border-t px-1 pt-2 text-xs font-semibold">
              Add to the project from this team
            </p>
            {addable.map((o) => (
              <label
                key={o.id}
                className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm"
              >
                <Checkbox
                  checked={chosen.includes(o.id)}
                  onCheckedChange={(c) => onChange(o.id, c === true)}
                />
                <span className="min-w-0 flex-1">{o.name}</span>
              </label>
            ))}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Dispatch / Installation people join once payment is cleared; until then their alerts wait. */
function WaitingTag() {
  return (
    <span
      className="bg-warning-soft text-warning rounded-full px-1.5 text-[0.6875rem] font-medium"
      title="Added to the team; joins the project once payment is cleared. Alerts wait until then."
    >
      joins after payment
    </span>
  );
}

/** Comments and the to-do's history (assigned, dates, files, done …) in one chat-style stream. */
function Discussion({
  todoId,
  projectId,
  closed,
}: {
  todoId: string;
  projectId: string;
  closed: boolean;
}) {
  const stream = useTodoStream(todoId);
  const q = stream.comments;
  const { user } = useAuth();
  const [text, setText] = useState('');
  const up = useImageUploader(projectId, MAX_IMAGES_PER_COMMENT);
  const create = useCreateTodoComment(todoId);
  const del = useDeleteTodoComment(todoId);
  const empty = text.trim() === '' && up.images.length === 0;

  function send() {
    create.mutate(
      {
        ...(text.trim() ? { text: text.trim() } : {}),
        ...(up.images.length ? { images: up.images } : {}),
      },
      {
        onSuccess: () => {
          setText('');
          up.reset();
        },
        onError: (e) => fail(e, 'Couldn’t post your comment.'),
      },
    );
  }

  return (
    <section aria-label="Discussion" className="border-t">
      {q.isPending ? (
        <Skeleton className="mt-4 h-12 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ul>
          {stream.items.map((it) =>
            it.kind === 'day' ? (
              <DayMarker key={`day-${it.at}`} label={it.label} />
            ) : it.kind === 'line' ? (
              <TodoHistoryLine key={it.line.id} line={it.line} />
            ) : (
              <Comment
                key={it.comment.id}
                c={it.comment}
                deleting={del.isPending}
                onDelete={() =>
                  del.mutate(it.comment.id, { onError: (e) => fail(e, 'Couldn’t delete.') })
                }
              />
            ),
          )}
        </ul>
      )}
      <fieldset disabled={closed} hidden={closed} className="min-w-0 space-y-2 py-4">
        <div className="flex items-start gap-3 sm:pl-[4.75rem]">
          <Avatar className="size-8 shrink-0">
            <AvatarFallback className="text-[0.625rem]">
              {initials(user?.name ?? '?')}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 space-y-2">
            <Textarea
              aria-label="Write a comment"
              placeholder="Add a comment here…"
              rows={1}
              value={text}
              maxLength={2000}
              className="min-h-9 border-dashed bg-transparent"
              onChange={(e) => setText(e.target.value)}
            />
            <PhotoAttach
              compact
              items={up.items}
              problem={up.problem}
              max={MAX_IMAGES_PER_COMMENT}
              onAdd={up.add}
              onRemove={up.remove}
              onRetry={up.retry}
            />
            {!empty && (
              <div className="flex justify-end">
                <Button size="sm" disabled={up.busy || create.isPending} onClick={send}>
                  {create.isPending ? 'Posting…' : up.busy ? 'Uploading…' : 'Comment'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </fieldset>
    </section>
  );
}

function Comment({
  c,
  deleting,
  onDelete,
}: {
  c: TodoCommentDto;
  deleting: boolean;
  onDelete: () => void;
}) {
  return (
    <li className="group flex gap-3 border-b py-4">
      <RowTime iso={c.createdAt} />
      <Avatar className="size-8 shrink-0">
        <AvatarFallback className="text-[0.625rem]">{initials(c.author.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <span className="font-semibold">{c.author.name}</span>
          <time dateTime={c.createdAt} className="text-muted-foreground text-xs sm:hidden">
            {relativeAge(c.createdAt)}
          </time>
          {c.canDelete && (
            <button
              type="button"
              className="text-muted-foreground hover:text-danger ml-auto text-xs md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              disabled={deleting}
              onClick={onDelete}
            >
              Delete
            </button>
          )}
        </p>
        {c.text && <p className="whitespace-pre-line">{c.text}</p>}
        {c.images.length > 0 && (
          <div className="mt-2 max-w-xs">
            <PhotoGrid images={c.images} />
          </div>
        )}
      </div>
    </li>
  );
}
