'use client';

import type { TodoDto } from '@vastu/contracts';
import { Paperclip, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { uploadTodoFile, useOverrideTodo, useUpdateTodo } from '@/lib/api/todos';
import { SystemLine } from './todo-bits';

const fail = (e: unknown, fallback: string) =>
  toast.error(e instanceof ApiError ? e.message : fallback);

/** The parts only a locked to-do has: its state, its files and the Admin's two ways past the lock. */
export function TodoSystem({ todo }: { todo: TodoDto }) {
  const s = todo.system;
  const update = useUpdateTodo(todo.id);
  const override = useOverrideTodo(todo.id);
  const [action, setAction] = useState<'start' | 'skip' | null>(null);
  const [reason, setReason] = useState('');
  const [uploading, setUploading] = useState(false);
  const files = todo.files.map(({ publicId, fileName, resourceType }) => ({
    publicId,
    fileName,
    resourceType,
  }));
  const save = (next: typeof files) =>
    update.mutate({ files: next }, { onError: (e) => fail(e, 'Couldn’t save the file.') });

  async function attach(file: File) {
    setUploading(true);
    try {
      save([...files, await uploadTodoFile(todo.projectId, file)]);
    } catch (e) {
      fail(e, 'Couldn’t upload the file.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="bg-muted/60 space-y-3 rounded-lg p-3 text-sm">
      <SystemLine t={todo} />
      {s?.skippedReason && <p>Not needed: {s.skippedReason}</p>}
      {s?.overrideReason && <p>Started early: {s.overrideReason}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {todo.files.map((f) => (
          <span
            key={f.publicId}
            className="bg-card inline-flex items-center gap-1 rounded-md border px-2 py-1"
          >
            <a href={f.url} target="_blank" rel="noreferrer" className="hover:underline">
              {f.fileName}
            </a>
            <button
              type="button"
              aria-label={`Remove ${f.fileName}`}
              onClick={() => save(files.filter((x) => x.publicId !== f.publicId))}
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <label className="text-primary inline-flex cursor-pointer items-center gap-1 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {uploading ? 'Uploading…' : 'Attach file'}
          <input
            type="file"
            className="sr-only"
            disabled={uploading || files.length >= 10}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void attach(file);
            }}
          />
        </label>
      </div>

      {s?.canOverride &&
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
              placeholder={action === 'start' ? 'Why start now?' : 'Why is it not needed?'}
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
          <div className="flex gap-2">
            {s.locked && (
              <Button size="sm" variant="outline" onClick={() => setAction('start')}>
                Start anyway
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setAction('skip')}>
              Not needed
            </Button>
          </div>
        ))}
    </div>
  );
}
