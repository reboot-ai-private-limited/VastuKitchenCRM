'use client';

import { MAX_MEASUREMENTS, type MeasurementDto, type TodoDto } from '@vastu/contracts';
import { Paperclip, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import {
  uploadTodoFile,
  useAddMeasurement,
  useLeadMeasurements,
  useRemoveMeasurement,
  useSetMeasurementFinal,
} from '@/lib/api/todos';
import { formatDate } from '@/lib/format';

const fail = (e: unknown, fallback: string) => toast.error(e instanceof ApiError ? e.message : fallback);

type NewFile = Awaited<ReturnType<typeof uploadTodoFile>>;

const Files = ({ files }: { files: Array<{ fileName: string; url: string }> }) =>
  files.length > 0 && (
    <ul className="flex flex-wrap gap-x-3 gap-y-1">
      {files.map((f, i) => (
        <li key={i}>
          <a href={f.url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1 hover:underline">
            <Paperclip className="size-3.5" aria-hidden />
            <span className="max-w-52 truncate">{f.fileName}</span>
          </a>
        </li>
      ))}
    </ul>
  );

/** The Measurement to-do: several measurements; one is Final, then someone marks the to-do done. */
export function MeasurementPanel({ todo }: { todo: TodoDto }) {
  const lead = useLeadMeasurements(todo.id);
  const setFinal = useSetMeasurementFinal(todo.id);
  const remove = useRemoveMeasurement(todo.id);
  const add = useAddMeasurement(todo.id);
  const [adding, setAdding] = useState(false);
  const list = todo.measurements ?? [];
  const canAdd = !!todo.system?.canAddMeasurement && list.length < MAX_MEASUREMENTS;
  const canFinal = !!todo.system?.canMarkFinal;
  const copied = new Set(list.map((m) => m.leadEntryId));
  const fromLead = (lead.data ?? []).filter((e) => !copied.has(e.id));

  const toggle = (m: MeasurementDto, final: boolean) =>
    setFinal.mutate(
      { id: m.id, final },
      {
        onError: (e) => fail(e, 'Couldn’t save.'),
      },
    );

  return (
    <section aria-label="Measurements" className="space-y-3 rounded-xl border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Measurements</h3>
        {canAdd && !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus /> Add measurement
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {todo.completed
          ? 'Reopen this to-do to change the final measurement.'
          : 'Mark one measurement Final, then mark the to-do done.'}
      </p>
      {adding && <AddForm todo={todo} onClose={() => setAdding(false)} />}

      {list.length === 0 && !adding && <p className="text-muted-foreground">No measurements yet.</p>}
      <ul className="space-y-2">
        {list.map((m) => (
          <li key={m.id} className="bg-card space-y-1.5 rounded-lg border p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{m.title}</span>
              {m.final ? (
                <Badge className="bg-success-soft text-success">Final</Badge>
              ) : (
                <Badge variant="secondary">Preliminary</Badge>
              )}
              <label className="ml-auto inline-flex items-center gap-1.5 text-xs">
                <Switch
                  checked={m.final}
                  disabled={!canFinal || setFinal.isPending || !!todo.completed}
                  onCheckedChange={(on) => toggle(m, on)}
                  aria-label={`Final: ${m.title}`}
                />
                Final
              </label>
              {!m.final && canAdd && !todo.completed && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${m.title}`}
                  className="text-muted-foreground hover:text-danger"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(m.id, { onError: (e) => fail(e, 'Couldn’t remove it.') })}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            {m.note && <p className="whitespace-pre-wrap">{m.note}</p>}
            <Files files={m.files} />
            <p className="text-muted-foreground text-xs">
              {m.by.name} · {formatDate(m.at)}
              {m.leadEntryId && ' · from the lead'}
            </p>
          </li>
        ))}
      </ul>

      {fromLead.length > 0 && (
        <details>
          <summary className="text-muted-foreground cursor-pointer text-xs">
            Taken at lead stage ({fromLead.length}), preliminary
          </summary>
          <ul className="mt-2 space-y-2">
            {fromLead.map((e) => (
              <li key={e.id} className="space-y-1 rounded-lg border border-dashed p-2.5">
                {e.note && <p className="whitespace-pre-wrap">{e.note}</p>}
                <Files files={e.files} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-xs">
                    {e.by} · {formatDate(e.at)}
                  </span>
                  {canAdd && canFinal && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={add.isPending || setFinal.isPending}
                      onClick={() =>
                        add.mutate(
                          { title: `Lead measurement, ${formatDate(e.at)}`, leadEntryId: e.id, files: [] },
                          {
                            onSuccess: (t) => {
                              const made = t.measurements?.find((m) => m.leadEntryId === e.id);
                              if (made) toggle(made, true);
                            },
                            onError: (err) => fail(err, 'Couldn’t copy it.'),
                          },
                        )
                      }
                    >
                      Make final
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function AddForm({ todo, onClose }: { todo: TodoDto; onClose: () => void }) {
  const add = useAddMeasurement(todo.id);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<NewFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  /** Up to 20 photos at once, four uploading at a time; one that fails does not stop the rest. */
  async function attach(chosen: File[]) {
    const picked = chosen.slice(0, 20 - files.length);
    if (chosen.length > picked.length) toast.info('At most 20 files in one measurement.');
    setUploading(true);
    setProgress({ done: 0, total: picked.length });
    let next = 0;
    const worker = async () => {
      while (next < picked.length) {
        const file = picked[next++]!;
        try {
          const up = await uploadTodoFile(todo.projectId, file);
          setFiles((list) => [...list, up]);
        } catch (e) {
          fail(e, `Couldn’t upload ${file.name}.`);
        }
        setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, picked.length) }, worker));
    setUploading(false);
    setProgress(null);
  }

  return (
    <div className="bg-muted/60 space-y-2 rounded-lg p-2.5">
      <Input autoFocus aria-label="Measurement title" placeholder="What was measured, e.g. Kitchen wall A" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      <Textarea aria-label="Sizes and notes" placeholder="Sizes and notes" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      {files.map((f) => (
        <div key={f.publicId} className="flex items-center gap-2">
          <span className="min-w-0 truncate">{f.fileName}</span>
          <button type="button" aria-label={`Remove ${f.fileName}`} onClick={() => setFiles(files.filter((x) => x.publicId !== f.publicId))}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-primary mr-auto inline-flex cursor-pointer items-center gap-1 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {uploading ? `Uploading ${progress?.done ?? 0} of ${progress?.total ?? 0}…` : files.length > 0 ? `Photos or files (${files.length})` : 'Photos or files'}
          <input
            type="file"
            multiple
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])];
              e.target.value = '';
              if (chosen.length > 0) void attach(chosen);
            }}
          />
        </label>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={!title.trim() || (!note.trim() && files.length === 0) || uploading || add.isPending}
          onClick={() =>
            add.mutate(
              { title: title.trim(), ...(note.trim() ? { note: note.trim() } : {}), files },
              { onSuccess: onClose, onError: (e) => fail(e, 'Couldn’t save the measurement.') },
            )
          }
        >
          Save measurement
        </Button>
      </div>
    </div>
  );
}
