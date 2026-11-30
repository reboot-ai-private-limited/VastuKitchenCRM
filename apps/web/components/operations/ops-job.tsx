'use client';

import type { OpsItemDto, OpsMediaDto, OpsProjectDto, OpsStageDto } from '@vastu/contracts';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleDot,
  Factory,
  FileText,
  Lock,
  MapPin,
  Plus,
  Upload,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import {
  useOpsJob,
  useResolveRequirement,
  useSetItem,
  useSetOwner,
  useStartOps,
} from '@/lib/api/operations';
import { useAuth } from '@/lib/auth';
import { formatINR } from '@/lib/format';
import {
  OPS_ITEM_LABEL,
  OPS_STAGE_LABEL,
  PAYMENT_MODE_LABEL,
  STAGE_HINT,
  shortDate,
} from '@/lib/operations';
import { cn } from '@/lib/utils';
import { HealthChip } from './health-chip';
import { CompleteDialog, ForecastDialog, RequirementDialog } from './ops-dialogs';
import { uploadOpsFile } from './ops-upload';

type Dialog =
  | { kind: 'forecast'; stage: OpsStageDto }
  | { kind: 'complete'; stage: OpsStageDto }
  | { kind: 'requirement' }
  | null;

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/**
 * A job in production, as a vertical stepper: each stage with its owner, forecast vs actual,
 * checklist and files, and the history of every date move. `embedded` drops the page chrome for
 * the project workspace's Production tab; `startable` shows "Send to production" when not started.
 */
export function OpsJob({
  projectId,
  embedded = false,
  startable = false,
  startBlocked,
}: {
  projectId: string;
  embedded?: boolean;
  startable?: boolean;
  /** Why it cannot be sent yet (e.g. design not approved). */
  startBlocked?: string | undefined;
}) {
  const q = useOpsJob(projectId);
  const start = useStartOps(projectId);
  const [dialog, setDialog] = useState<Dialog>(null);

  if (q.isError && q.error instanceof ApiError && q.error.isNotFound) {
    return (
      <EmptyState
        icon={Factory}
        title="Not in production yet"
        description={
          startable
            ? (startBlocked ?? 'Send it to production to start the cut list, BOQ and factory work.')
            : 'It shows up here once the design is approved and sent to production.'
        }
        action={
          startable && !startBlocked ? (
            <Button
              disabled={start.isPending}
              onClick={() =>
                start.mutate(undefined, {
                  onSuccess: () =>
                    toast.success('Sent to production. The production team has been told.'),
                  onError: (e) => toast.error(message(e)),
                })
              }
            >
              <Factory /> {start.isPending ? 'Sending…' : 'Send to production'}
            </Button>
          ) : undefined
        }
      />
    );
  }
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.isPending)
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const job = q.data;
  return (
    <div className={cn('space-y-5', embedded ? 'p-4' : '')}>
      {!embedded && (
        <Link
          href="/operations"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" /> Production
        </Link>
      )}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h1 className={cn('font-semibold tracking-tight', embedded ? 'text-lg' : 'text-xl')}>
            {embedded ? 'Production' : job.projectName}
          </h1>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-sm">
            <span>{job.customer.name}</span>
            {job.siteAddress && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" aria-hidden /> {job.siteAddress}
              </span>
            )}
            <span>Started {shortDate(job.startedAt)}</span>
          </p>
        </div>
        <HealthChip health={job.health} />
      </header>

      <ol className="space-y-0">
        {job.stages.map((s, i) => (
          <StageRow
            key={s.key}
            job={job}
            stage={s}
            last={i === job.stages.length - 1}
            onDialog={setDialog}
          />
        ))}
      </ol>

      <Requirements job={job} onRaise={() => setDialog({ kind: 'requirement' })} />

      {dialog?.kind === 'forecast' && (
        <ForecastDialog
          projectId={projectId}
          stage={dialog.stage}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'complete' && (
        <CompleteDialog
          projectId={projectId}
          stage={dialog.stage}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'requirement' && (
        <RequirementDialog projectId={projectId} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function StageRow({
  job,
  stage: s,
  last,
  onDialog,
}: {
  job: OpsProjectDto;
  stage: OpsStageDto;
  last: boolean;
  onDialog: (d: Dialog) => void;
}) {
  const { user } = useAuth();
  const setOwner = useSetOwner(job.projectId);
  const open = s.status === 'ACTIVE';
  const done = s.status === 'DONE';
  const allTicked = s.items.every((i) => i.done);
  const mineToTake = s.canAct && !done && s.owner?.id !== user?.id && user?.role !== 'ADMIN';

  return (
    <li className="relative flex gap-3 pb-5">
      {!last && (
        <span
          aria-hidden
          className={cn(
            'absolute top-7 bottom-0 left-[13px] w-px',
            done ? 'bg-primary' : 'bg-border',
          )}
        />
      )}
      <span
        className={cn(
          'z-10 flex size-7 shrink-0 items-center justify-center rounded-full border-2',
          done && 'border-primary bg-primary text-primary-foreground',
          open && 'border-primary bg-card text-primary',
          s.status === 'LOCKED' && 'border-border bg-muted text-muted-foreground',
        )}
        aria-label={done ? 'Done' : open ? 'In progress' : 'Waiting'}
      >
        {done ? (
          <Check className="size-4" />
        ) : open ? (
          <CircleDot className="size-4" />
        ) : (
          <Lock className="size-3.5" />
        )}
      </span>

      <div
        className={cn(
          'min-w-0 flex-1 space-y-2 rounded-xl border p-3',
          open ? 'bg-card shadow-card' : 'bg-muted/30',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-semibold">{OPS_STAGE_LABEL[s.key]}</h2>
            {!done && <p className="text-muted-foreground text-xs">{STAGE_HINT[s.key]}</p>}
          </div>
          <HealthChip health={s.health} slips={s.slips} />
        </div>

        <dl className="text-muted-foreground grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          <div>
            <dt>Owner</dt>
            <dd className="text-foreground font-medium">{s.owner?.name ?? 'Unassigned'}</dd>
          </div>
          <div>
            <dt>Forecast</dt>
            <dd className="text-foreground font-medium">{shortDate(s.forecastOn)}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd className="text-foreground">{s.startedAt ? shortDate(s.startedAt) : '—'}</dd>
          </div>
          <div>
            <dt>Done</dt>
            <dd className="text-foreground">
              {s.doneAt ? `${shortDate(s.doneAt)}${s.doneBy ? ` · ${s.doneBy.name}` : ''}` : '—'}
            </dd>
          </div>
        </dl>

        {s.payment && (
          <p className="bg-success-soft text-success rounded-md px-2 py-1 text-sm">
            {formatINR(s.payment.amount)} by {PAYMENT_MODE_LABEL[s.payment.mode]}
            {s.payment.by ? ` · recorded by ${s.payment.by.name}` : ''}
          </p>
        )}
        {s.note && <p className="text-sm">“{s.note}”</p>}

        {s.items.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {s.items.map((item) => (
              <ItemRow key={item.key} job={job} stage={s} item={item} />
            ))}
          </ul>
        )}

        {s.canAct && !done && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onDialog({ kind: 'forecast', stage: s })}
            >
              {s.forecastOn ? 'Move date' : 'Set date'}
            </Button>
            {mineToTake && (
              <Button
                size="sm"
                variant="ghost"
                disabled={setOwner.isPending}
                onClick={() =>
                  setOwner.mutate(
                    { stage: s.key, ownerId: user!.id },
                    { onError: (e) => toast.error(message(e)) },
                  )
                }
              >
                <UserPlus /> Take it
              </Button>
            )}
            {open && (
              <Button
                size="sm"
                disabled={!allTicked}
                title={allTicked ? undefined : 'Tick off every item first'}
                onClick={() => onDialog({ kind: 'complete', stage: s })}
              >
                {s.key === 'PAYMENT'
                  ? 'Record payment'
                  : s.key === 'HANDOVER'
                    ? 'Hand over'
                    : 'Mark done'}
              </Button>
            )}
          </div>
        )}

        {s.forecastChanges.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="text-muted-foreground hover:text-foreground group inline-flex items-center gap-1 text-xs">
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
              Date history ({s.forecastChanges.length})
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ol className="mt-2 space-y-1 text-xs">
                {s.forecastChanges.map((c, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="tabular">
                      {c.from ? `${shortDate(c.from)} → ` : 'Set to '}
                      <strong>{shortDate(c.to)}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      {c.by?.name ?? 'Someone'}, {new Date(c.at).toLocaleDateString('en-IN')}
                    </span>
                    {c.reason && <span className="w-full italic">“{c.reason}”</span>}
                  </li>
                ))}
              </ol>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </li>
  );
}

/** A production list (with its file) or a factory step. */
function ItemRow({
  job,
  stage,
  item,
}: {
  job: OpsProjectDto;
  stage: OpsStageDto;
  item: OpsItemDto;
}) {
  const set = useSetItem(job.projectId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const editable = stage.canAct && stage.status === 'ACTIVE';
  const isList = stage.key === 'PRODUCTION_LISTS';
  const id = `item-${stage.key}-${item.key}`;

  const save = (done: boolean, files?: Awaited<ReturnType<typeof uploadOpsFile>>[]) =>
    set.mutate(
      { stage: stage.key, item: item.key, body: { done, ...(files ? { files } : {}) } },
      { onError: (e) => toast.error(message(e)) },
    );

  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      const files = await Promise.all([...list].map((f) => uploadOpsFile(job.projectId, f)));
      // Uploading the list is what "done" means for it.
      save(true, files);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <Checkbox
        id={id}
        checked={item.done}
        disabled={!editable || set.isPending}
        onCheckedChange={(c) => save(c === true)}
      />
      <label htmlFor={id} className={cn('flex-1 text-sm', item.done && 'text-muted-foreground')}>
        {OPS_ITEM_LABEL[item.key]}
        {item.doneBy && (
          <span className="text-muted-foreground ml-2 text-xs">
            {item.doneBy.name}
            {item.doneAt ? `, ${shortDate(item.doneAt)}` : ''}
          </span>
        )}
      </label>
      {item.files.map((f) => (
        <a
          key={f.publicId}
          href={f.downloadUrl}
          target="_blank"
          rel="noreferrer"
          className="text-primary inline-flex max-w-40 items-center gap-1 truncate text-xs hover:underline"
        >
          <FileText className="size-3.5 shrink-0" /> {f.fileName ?? 'File'}
        </a>
      ))}
      {isList && editable && (
        <>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="sr-only"
            aria-label={`Upload ${OPS_ITEM_LABEL[item.key]}`}
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
          >
            <Upload /> {uploading ? 'Uploading…' : 'Upload'}
          </Button>
        </>
      )}
    </li>
  );
}

function Requirements({ job, onRaise }: { job: OpsProjectDto; onRaise: () => void }) {
  const resolve = useResolveRequirement(job.projectId);
  const canResolve = job.stages.some(
    (s) => (s.key === 'INSTALLATION' || s.key === 'HANDOVER') && s.canAct,
  );
  const handedOver = job.stages.find((s) => s.key === 'HANDOVER')?.status === 'DONE';
  const open = job.requirements.filter((r) => r.status === 'OPEN').length;

  return (
    <section aria-labelledby="req-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="req-title" className="font-semibold">
          Additional requirements{' '}
          {open > 0 && <StatusBadge kind="tone" tone="warning" label={`${open} open`} />}
        </h2>
        {!handedOver && (
          <Button size="sm" variant="outline" onClick={onRaise}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {job.requirements.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nothing extra yet. Anything the site needs (text, photos, video, a voice note) goes here.
        </p>
      ) : (
        <ul className="space-y-2">
          {job.requirements.map((r) => (
            <li key={r.id} className="bg-card space-y-2 rounded-xl border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {r.text && <p className="text-sm whitespace-pre-wrap">{r.text}</p>}
                  <p className="text-muted-foreground text-xs">
                    {r.raisedBy?.name ?? 'Someone'},{' '}
                    {new Date(r.raisedAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                {r.status === 'RESOLVED' ? (
                  <StatusBadge kind="tone" tone="success" label="Resolved" />
                ) : canResolve ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resolve.isPending}
                    onClick={() =>
                      resolve.mutate({ id: r.id }, { onError: (e) => toast.error(message(e)) })
                    }
                  >
                    Resolve
                  </Button>
                ) : (
                  <StatusBadge kind="tone" tone="warning" label="Open" />
                )}
              </div>
              {r.media.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {r.media.map((m) => (
                    <Media key={m.publicId} m={m} />
                  ))}
                </div>
              )}
              {r.resolution && (
                <p className="text-muted-foreground text-xs">Resolution: {r.resolution}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Media({ m }: { m: OpsMediaDto }) {
  if (m.kind === 'IMAGE')
    return (
      <a href={m.url} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={m.thumbUrl ?? m.url}
          alt={m.fileName ?? 'Photo'}
          className="size-20 rounded-md object-cover"
        />
      </a>
    );
  if (m.kind === 'VIDEO')
    return (
      <video src={m.url} poster={m.thumbUrl ?? undefined} controls className="h-32 rounded-md" />
    );
  if (m.kind === 'AUDIO')
    return (
      <audio src={m.url} controls className="h-10 max-w-full" aria-label="Voice note">
        <track kind="captions" />
      </audio>
    );
  return (
    <a
      href={m.downloadUrl}
      target="_blank"
      rel="noreferrer"
      className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
    >
      <FileText className="size-4" /> {m.fileName ?? 'File'}
    </a>
  );
}
