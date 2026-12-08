'use client';

import type { TodoDto } from '@vastu/contracts';
import { Paperclip, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { PaymentPanel } from '@/components/operations/payment-panel';
import { VoiceRecorder } from '@/components/operations/voice-recorder';
import { ApiError } from '@/lib/api/client';
import { useOpsJob } from '@/lib/api/operations';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { uploadTodoFile, useOverrideTodo, useUpdateTodo, useSetTodoStatus } from '@/lib/api/todos';
import { SystemLine } from './todo-bits';

const fail = (e: unknown, fallback: string) =>
  toast.error(e instanceof ApiError ? e.message : fallback);

/** The parts only a locked to-do has: its state, its files and the Admin's two ways past the lock. */
export function TodoSystem({ todo }: { todo: TodoDto }) {
  const s = todo.system;
  const payment = s?.paymentPercent != null;
  const job = useOpsJob(todo.projectId, payment);
  const update = useUpdateTodo(todo.id);
  const override = useOverrideTodo(todo.id);
  const [action, setAction] = useState<'start' | 'skip' | 'clear' | null>(null);
  const { user } = useAuth();
  const canClear =
    payment && !s?.locked && !todo.completed && ['ADMIN', 'ACCOUNTS'].includes(user?.role ?? '');
  const [reason, setReason] = useState('');
  const setStatus = useSetTodoStatus(todo.id);
  const [uploading, setUploading] = useState(false);
  // A "needs a file" to-do: finish it with this upload, or keep it open for more files.
  const offerDone = !!s?.needsFile && !todo.completed && !s.locked;
  const [markDone, setMarkDone] = useState(true);
  const files = todo.files.map(({ publicId, fileName, resourceType }) => ({
    publicId,
    fileName,
    resourceType,
  }));
  const save = (next: typeof files, done = false) =>
    update.mutate(
      { files: next, ...(done ? { markDone: true } : {}) },
      {
        onSuccess: (t) => {
          if (done && t.completed) toast.success('Files saved and marked done');
        },
        onError: (e) => fail(e, 'Couldn’t save the file.'),
      },
    );

  /** Uploads every chosen file, then saves them together; one failure doesn't lose the rest. */
  async function attach(chosen: File[]) {
    setUploading(true);
    const added: typeof files = [];
    for (const file of chosen.slice(0, 30 - files.length)) {
      try {
        added.push(await uploadTodoFile(todo.projectId, file));
      } catch (e) {
        fail(e, `Couldn’t upload ${file.name}.`);
      }
    }
    if (added.length > 0) save([...files, ...added], offerDone && markDone);
    setUploading(false);
  }

  return (
    <div className="bg-muted/60 space-y-3 rounded-lg p-3 text-sm">
      <SystemLine t={todo} />
      {!!s?.statuses?.length && !s.locked && (
        <div role="group" aria-label="Status" className="flex flex-wrap items-center gap-1.5">
          {/* The last step is "done", reached with the Mark done / Approve button. */}
          {s.statuses.map((name, i) => (
            <Button
              key={name}
              type="button"
              size="sm"
              variant={s.status === name ? 'default' : 'outline'}
              aria-pressed={s.status === name}
              disabled={!s.canChangeStatus || setStatus.isPending || i === s.statuses!.length - 1}
              onClick={() =>
                setStatus.mutate(name, { onError: (e) => fail(e, 'Couldn’t change the status.') })
              }
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      {s?.skippedReason && <p>Not needed: {s.skippedReason}</p>}
      {s?.overrideReason && <p>Started early: {s.overrideReason}</p>}
      {s?.clearedReason && <p>Cleared with amount due: {s.clearedReason}</p>}
      {payment && !todo.completed && (
        <p>Done by itself once {s.paymentPercent}% of the order value is received.</p>
      )}
      {payment &&
        (job.data?.money ? (
          <PaymentPanel
            projectId={todo.projectId}
            money={job.data.money}
            canClear={false}
            onClear={() => {}}
          />
        ) : (
          !job.isPending && <p>Payments can be recorded once the design is approved.</p>
        ))}

      {todo.files.length > 0 && (
        <ul className="bg-card divide-y rounded-md border" aria-label="Files">
          {todo.files.map((f) => (
            <li key={f.publicId} className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate font-medium hover:underline"
                >
                  {f.fileName}
                </a>
                {f.addedAt && (
                  <span className="text-muted-foreground text-xs">
                    {f.addedBy ? `${f.addedBy} · ` : ''}
                    {formatDate(f.addedAt)}
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label={`Remove ${f.fileName}`}
                onClick={() => save(files.filter((x) => x.publicId !== f.publicId))}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-primary inline-flex cursor-pointer items-center gap-1 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {uploading ? 'Uploading…' : 'Attach files'}
          <input
            type="file"
            multiple
            className="sr-only"
            disabled={uploading || files.length >= 30}
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])];
              e.target.value = '';
              if (chosen.length > 0) void attach(chosen);
            }}
          />
        </label>
        {todo.siteRequirement && (
          <VoiceRecorder disabled={uploading} onRecorded={(file) => void attach([file])} />
        )}
        {offerDone && (
          <label className="ml-auto inline-flex items-center gap-2 text-sm">
            <Switch
              checked={markDone}
              onCheckedChange={setMarkDone}
              aria-describedby={`md-${todo.id}`}
            />
            Mark done after upload
            <span id={`md-${todo.id}`} className="sr-only">
              Turn off to add more files first and tick it done later.
            </span>
          </label>
        )}
      </div>

      {(s?.canOverride || canClear) &&
        (action ? (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              override.mutate(
                { action, reason: reason.trim() },
                {
                  onSuccess: () => {
                    setAction(null);
                    setReason('');
                  },
                  onError: (err) => fail(err, 'Couldn’t do that.'),
                },
              );
            }}
          >
            <Input
              autoFocus
              aria-label="Reason"
              placeholder={
                action === 'start'
                  ? 'Why start now?'
                  : action === 'clear'
                    ? 'Why can it go with money due?'
                    : 'Why is it not needed?'
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-w-48 flex-1"
            />
            <Button
              size="sm"
              type="submit"
              disabled={reason.trim().length < 3 || override.isPending}
            >
              Confirm
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setAction(null)}>
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            {canClear && (
              <Button size="sm" variant="outline" onClick={() => setAction('clear')}>
                Clear with amount due
              </Button>
            )}
            {s?.canOverride && s.locked && (
              <Button size="sm" variant="outline" onClick={() => setAction('start')}>
                Start anyway
              </Button>
            )}
            {s?.canOverride && (
              <Button size="sm" variant="outline" onClick={() => setAction('skip')}>
                Not needed
              </Button>
            )}
          </div>
        ))}
    </div>
  );
}
