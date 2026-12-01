'use client';

import type { OpsItemDto, OpsProjectDto, OpsStageDto } from '@vastu/contracts';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Factory,
  Lock,
  PartyPopper,
  Plus,
  Star,
  Upload,
} from 'lucide-react';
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
  useRemoveItemFile,
  useRemoveRequirementMedia,
  useResolveRequirement,
  useSetItem,
  useStartOps,
} from '@/lib/api/operations';
import {
  OPS_ITEM_LABEL,
  OPS_STAGE_LABEL,
  STAGE_ACTION,
  STAGE_HINT,
  nextStep,
  punctuality,
  shortDate,
} from '@/lib/operations';
import { cn } from '@/lib/utils';
import { HealthChip } from './health-chip';
import { MediaGrid } from './media-grid';
import { PaymentPanel } from './payment-panel';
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
 * The project's Production tab. Built to answer three questions at a glance:
 *   1. Is anything mine, and what exactly do I do now?   → the "next step" banner
 *   2. Where is the job overall?                          → the stage tracker
 *   3. Who is on each stage, and is it on time?           → one card per stage, only the open one expanded
 */
export function OpsJob({
  projectId,
  startable = false,
  startBlocked,
}: {
  projectId: string;
  startable?: boolean;
  /** Why it cannot be sent yet (e.g. design not approved). */
  startBlocked?: string | undefined;
}) {
  const q = useOpsJob(projectId);
  const start = useStartOps(projectId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  if (q.isError && q.error instanceof ApiError && q.error.isNotFound) {
    return (
      <EmptyState
        icon={Factory}
        title="Not in production yet"
        description={
          startable
            ? (startBlocked ?? 'Send it to production to start the BOQ, lists and factory work.')
            : 'This tab fills in once the design is approved and the project is sent to production.'
        }
        action={
          startable && !startBlocked ? (
            <Button
              disabled={start.isPending}
              onClick={() =>
                start.mutate(undefined, {
                  onSuccess: () => toast.success('Sent to production. The teams have been told.'),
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
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const job = q.data;
  const payStage = job.stages.find((s) => s.key === 'PAYMENT');
  const isOpen = (s: OpsStageDto) => s.status === 'ACTIVE' || expanded.has(s.key);
  const toggle = (key: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const jump = (key: string) => {
    setExpanded((cur) => new Set(cur).add(key));
    requestAnimationFrame(() =>
      document
        .getElementById(`stage-${key}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  return (
    <div className="space-y-4 p-4">
      <NextStepBanner job={job} onDialog={setDialog} onJump={jump} />
      <Tracker job={job} onJump={jump} />
      {job.money && (
        <PaymentPanel
          projectId={projectId}
          money={job.money}
          canClear={payStage?.status === 'ACTIVE' && payStage.canAct}
          onClear={() => payStage && setDialog({ kind: 'complete', stage: payStage })}
        />
      )}

      <ol className="space-y-2">
        {job.stages.map((s) => (
          <StageCard
            key={s.key}
            job={job}
            stage={s}
            open={isOpen(s)}
            onToggle={() => toggle(s.key)}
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
          money={job.money}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'requirement' && (
        <RequirementDialog projectId={projectId} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

/* ── 1. "what do I do now" ──────────────────────────────────────────────── */

function NextStepBanner({
  job,
  onDialog,
  onJump,
}: {
  job: OpsProjectDto;
  onDialog: (d: Dialog) => void;
  onJump: (key: string) => void;
}) {
  const step = nextStep(job.stages);

  if (step.kind === 'done')
    return (
      <div className="bg-success-soft text-success flex items-center gap-3 rounded-xl p-4">
        <PartyPopper className="size-5 shrink-0" aria-hidden />
        <p className="font-medium">
          Handed over{step.stage?.doneAt ? ` on ${shortDate(step.stage.doneAt)}` : ''}. All done.
        </p>
      </div>
    );

  const stage = job.stages.find((s) => s.key === step.stage.key)!;
  if (step.kind === 'waiting')
    return (
      <div className="bg-muted/60 flex flex-wrap items-center gap-3 rounded-xl p-4">
        <Clock className="text-muted-foreground size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            Nothing for you right now
          </p>
          <p>
            Waiting on <strong>{OPS_STAGE_LABEL[stage.key]}</strong>
            {stage.owner ? ` — ${stage.owner.name}` : ' — nobody assigned yet'}
            {stage.forecastOn ? ` · planned ${shortDate(stage.forecastOn)}` : ''}
          </p>
        </div>
        <HealthChip health={stage.health} slips={stage.slips} />
      </div>
    );

  const allTicked = stage.items.every((i) => i.done);
  return (
    <div className="border-primary bg-primary-soft flex flex-wrap items-center gap-3 rounded-xl border-l-4 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-primary text-xs font-semibold tracking-wide uppercase">
          Your turn · {OPS_STAGE_LABEL[stage.key]}
        </p>
        <p className="text-base font-semibold">{step.todo}</p>
        <p className="text-muted-foreground text-sm">
          {stage.forecastOn ? `Planned for ${shortDate(stage.forecastOn)}` : 'No date planned yet'}
          {stage.items.length > 0 &&
            ` · ${stage.items.filter((i) => i.done).length} of ${stage.items.length} done`}
        </p>
      </div>
      {!stage.forecastOn ? (
        <Button onClick={() => onDialog({ kind: 'forecast', stage })}>Plan date</Button>
      ) : allTicked ? (
        <Button onClick={() => onDialog({ kind: 'complete', stage })}>
          {STAGE_ACTION[stage.key]}
        </Button>
      ) : (
        <Button onClick={() => onJump(stage.key)}>
          Open checklist <ArrowRight />
        </Button>
      )}
    </div>
  );
}

/* ── 2. where is the job ────────────────────────────────────────────────── */

function Tracker({ job, onJump }: { job: OpsProjectDto; onJump: (key: string) => void }) {
  return (
    <nav aria-label="Production stages" className="-mx-4 overflow-x-auto px-4">
      <ol className="flex min-w-max items-center gap-1">
        {job.stages.map((s, i) => {
          const late = s.health === 'LATE';
          return (
            <li key={s.key} className="flex items-center gap-1">
              {i > 0 && (
                <span
                  aria-hidden
                  className={cn('h-px w-4', s.status === 'LOCKED' ? 'bg-border' : 'bg-primary')}
                />
              )}
              <button
                type="button"
                onClick={() => onJump(s.key)}
                aria-current={s.status === 'ACTIVE' ? 'step' : undefined}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap',
                  s.status === 'DONE' && 'border-primary/30 bg-primary-soft text-primary',
                  s.status === 'ACTIVE' &&
                    !late &&
                    'border-primary bg-primary text-primary-foreground',
                  s.status === 'ACTIVE' && late && 'border-danger bg-danger text-white',
                  s.status === 'LOCKED' && 'text-muted-foreground',
                )}
              >
                {s.status === 'DONE' && <Check className="size-3" aria-hidden />}
                {OPS_STAGE_LABEL[s.key]}
                {s.canAct && s.status !== 'DONE' && <span className="sr-only"> (your part)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ── 3. one card per stage ──────────────────────────────────────────────── */

function TeamChips({ stage }: { stage: OpsStageDto }) {
  if (stage.team.length === 0)
    return <span className="text-warning text-xs">Nobody assigned yet</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {stage.team.map((m) => (
        <span
          key={m.id}
          className={cn(
            'bg-secondary inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
            m.lead && 'bg-primary-soft text-primary font-medium',
          )}
          title={m.lead ? 'Team lead: gets the alerts' : undefined}
        >
          {m.lead && <Star className="size-3 fill-current" aria-label="Team lead" />}
          {m.name}
        </span>
      ))}
    </span>
  );
}

function StageCard({
  job,
  stage: s,
  open,
  onToggle,
  onDialog,
}: {
  job: OpsProjectDto;
  stage: OpsStageDto;
  open: boolean;
  onToggle: () => void;
  onDialog: (d: Dialog) => void;
}) {
  const done = s.status === 'DONE';
  const active = s.status === 'ACTIVE';
  const yours = s.canAct && !done;
  const timing = punctuality(s.forecastOn, s.doneAt);
  const allTicked = s.items.every((i) => i.done);

  const summary = done
    ? `Finished ${shortDate(s.doneAt)}${s.doneBy ? ` by ${s.doneBy.name}` : ''}${timing ? ` · ${timing}` : ''}`
    : active
      ? s.forecastOn
        ? `Planned for ${shortDate(s.forecastOn)}`
        : 'In progress · no date planned'
      : s.forecastOn
        ? `Starts after the earlier stages · planned ${shortDate(s.forecastOn)}`
        : 'Starts after the earlier stages';

  return (
    <li
      id={`stage-${s.key}`}
      className={cn(
        'scroll-mt-4 rounded-xl border',
        active ? 'bg-card shadow-card' : 'bg-muted/20',
        active && yours && 'border-primary',
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-3 text-left"
      >
        <span
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full',
            done && 'bg-primary text-primary-foreground',
            active && 'bg-primary-soft text-primary ring-primary ring-2',
            s.status === 'LOCKED' && 'bg-muted text-muted-foreground',
          )}
          aria-hidden
        >
          {done ? (
            <Check className="size-4" />
          ) : s.status === 'LOCKED' ? (
            <Lock className="size-3.5" />
          ) : (
            <span className="bg-primary size-2 rounded-full" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{OPS_STAGE_LABEL[s.key]}</span>
            {yours && <StatusBadge kind="tone" tone="accent" label="Your part" />}
            {!done && s.health !== 'NONE' && <HealthChip health={s.health} slips={s.slips} />}
            {done && timing?.endsWith('late') && (
              <StatusBadge kind="tone" tone="warning" label={timing} />
            )}
          </span>
          <span className="text-muted-foreground block text-xs">{summary}</span>
        </span>
        <ChevronDown
          className={cn('text-muted-foreground size-4 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open && (
        <div className="space-y-3 border-t p-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-muted-foreground text-xs">Team</span>
            <TeamChips stage={s} />
          </div>
          {!done && <p className="text-muted-foreground text-sm">{STAGE_HINT[s.key]}</p>}

          {s.note && <p className="bg-muted rounded-md px-3 py-2 text-sm">“{s.note}”</p>}

          {s.items.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {s.items.map((item, i) => (
                <ItemRow
                  key={item.key}
                  job={job}
                  stage={s}
                  item={item}
                  isNext={!item.done && s.items.slice(0, i).every((x) => x.done)}
                />
              ))}
            </ul>
          )}

          {s.canAct && !done && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onDialog({ kind: 'forecast', stage: s })}
              >
                {s.forecastOn ? 'Change date' : 'Plan date'}
              </Button>
              {active && (
                <Button
                  size="sm"
                  disabled={!allTicked}
                  title={allTicked ? undefined : 'Tick off every item first'}
                  onClick={() => onDialog({ kind: 'complete', stage: s })}
                >
                  {STAGE_ACTION[s.key]}
                </Button>
              )}
            </div>
          )}

          {s.forecastChanges.length > 1 && (
            <Collapsible>
              <CollapsibleTrigger className="text-muted-foreground hover:text-foreground group inline-flex items-center gap-1 text-xs">
                <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
                Date changes ({s.forecastChanges.length - 1})
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ol className="mt-2 space-y-1.5 border-l pl-3 text-xs">
                  {s.forecastChanges.map((c, i) => (
                    <li key={i}>
                      {c.from ? (
                        <>
                          Moved {shortDate(c.from)} → <strong>{shortDate(c.to)}</strong>
                        </>
                      ) : (
                        <>
                          First planned for <strong>{shortDate(c.to)}</strong>
                        </>
                      )}
                      <span className="text-muted-foreground">
                        {' '}
                        · {c.by?.name ?? 'Someone'}, {shortDate(c.at)}
                      </span>
                      {c.reason && <span className="block italic">“{c.reason}”</span>}
                    </li>
                  ))}
                </ol>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </li>
  );
}

/** A production list (with its files) or a factory step. */
function ItemRow({
  job,
  stage,
  item,
  isNext,
}: {
  job: OpsProjectDto;
  stage: OpsStageDto;
  item: OpsItemDto;
  isNext: boolean;
}) {
  const set = useSetItem(job.projectId);
  const removeFile = useRemoveItemFile(job.projectId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const editable = stage.canAct && stage.status === 'ACTIVE';
  // Items that are files: the final BOQ and the production lists (factory steps are just ticks).
  const isList = stage.key === 'PRODUCTION_LISTS' || stage.key === 'FINAL_ESTIMATE';
  const id = `item-${stage.key}-${item.key}`;

  const save = (
    done: boolean,
    files?: Awaited<ReturnType<typeof uploadOpsFile>>[],
    onSaved?: () => void,
  ) =>
    set.mutate(
      { stage: stage.key, item: item.key, body: { done, ...(files ? { files } : {}) } },
      {
        onSuccess: onSaved,
        onError: (e) => toast.error(message(e)),
      },
    );

  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      const files = await Promise.all([...list].map((f) => uploadOpsFile(job.projectId, f)));
      // Uploading the list is what "done" means for it.
      save(true, files, () => toast.success(`${OPS_ITEM_LABEL[item.key]} uploaded`));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <li className={cn('space-y-2 px-3 py-2.5', editable && isNext && 'bg-primary-soft/40')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Checkbox
          id={id}
          checked={item.done}
          disabled={!editable || set.isPending}
          onCheckedChange={(c) => save(c === true)}
        />
        <label htmlFor={id} className={cn('flex-1 text-sm', item.done && 'text-muted-foreground')}>
          <span className={cn(!item.done && editable && isNext && 'font-semibold')}>
            {OPS_ITEM_LABEL[item.key]}
          </span>
          {item.doneBy && (
            <span className="text-muted-foreground ml-2 text-xs">
              ✓ {item.doneBy.name}
              {item.doneAt ? `, ${shortDate(item.doneAt)}` : ''}
            </span>
          )}
          {!item.done && editable && isNext && (
            <span className="text-primary ml-2 text-xs font-medium">← next</span>
          )}
        </label>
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
              variant={item.done ? 'ghost' : 'outline'}
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
            >
              <Upload /> {uploading ? 'Uploading…' : item.files.length ? 'Add file' : 'Upload'}
            </Button>
          </>
        )}
      </div>
      {item.files.length > 0 && (
        <div className="pl-7">
          <MediaGrid
            media={item.files}
            size="sm"
            onRemove={(publicId) =>
              removeFile.mutate(
                { stage: stage.key, item: item.key, publicId },
                {
                  onSuccess: () => toast.success('File removed'),
                  onError: (e) => toast.error(message(e)),
                },
              )
            }
          />
        </div>
      )}
    </li>
  );
}

/* ── additional requirements ─────────────────────────────────────────────── */

function Requirements({ job, onRaise }: { job: OpsProjectDto; onRaise: () => void }) {
  const resolve = useResolveRequirement(job.projectId);
  const removeMedia = useRemoveRequirementMedia(job.projectId);
  const canResolve = job.stages.some(
    (s) => (s.key === 'INSTALLATION' || s.key === 'HANDOVER') && s.canAct,
  );
  const handedOver = job.stages.find((s) => s.key === 'HANDOVER')?.status === 'DONE';
  const open = job.requirements.filter((r) => r.status === 'OPEN').length;

  return (
    <section aria-labelledby="req-title" className="space-y-3 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 id="req-title" className="flex items-center gap-2 font-semibold">
            Additional requirements
            {open > 0 && <StatusBadge kind="tone" tone="warning" label={`${open} open`} />}
          </h2>
          <p className="text-muted-foreground text-xs">
            Anything extra the site needs. Handover waits until all are resolved.
          </p>
        </div>
        {!handedOver && (
          <Button size="sm" variant="outline" onClick={onRaise}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {job.requirements.length > 0 && (
        <ul className="space-y-2">
          {job.requirements.map((r) => (
            <li
              key={r.id}
              className={cn(
                'space-y-2 rounded-xl border p-3',
                r.status === 'OPEN' ? 'bg-card' : 'bg-muted/30',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {r.text && <p className="text-sm whitespace-pre-wrap">{r.text}</p>}
                  <p className="text-muted-foreground text-xs">
                    {r.raisedBy?.name ?? 'Someone'} · {shortDate(r.raisedAt)}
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
                    Mark resolved
                  </Button>
                ) : (
                  <StatusBadge kind="tone" tone="warning" label="Open" />
                )}
              </div>
              {r.media.length > 0 && (
                <MediaGrid
                  media={r.media}
                  size="sm"
                  onRemove={(publicId) =>
                    removeMedia.mutate(
                      { requirementId: r.id, publicId },
                      {
                        onSuccess: () => toast.success('File removed'),
                        onError: (e) => toast.error(message(e)),
                      },
                    )
                  }
                />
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
