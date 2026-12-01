'use client';

import type { OpsItemDto, OpsProjectDto, OpsStageDto } from '@vastu/contracts';
import { CalendarDays, ChevronDown, Lock, Star, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useRemoveItemFile, useSetItem } from '@/lib/api/operations';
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
import { type OpsDialog, opsErrorMessage } from './ops-common';
import { uploadOpsFile } from './ops-upload';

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

/**
 * The selected stage, always open: who is on it, when it is due, its checklist and its actions.
 * When it is the viewer's own open stage, the header says exactly what to do next.
 */
export function StagePanel({
  job,
  stage: s,
  onDialog,
}: {
  job: OpsProjectDto;
  stage: OpsStageDto;
  onDialog: (d: OpsDialog) => void;
}) {
  const done = s.status === 'DONE';
  const active = s.status === 'ACTIVE';
  const locked = s.status === 'LOCKED';
  const yours = s.canAct && !done;
  const index = job.stages.findIndex((x) => x.key === s.key);
  const timing = punctuality(s.forecastOn, s.doneAt);
  const ticked = s.items.filter((i) => i.done).length;
  const allTicked = ticked === s.items.length;
  const step = nextStep(job.stages);
  const todo = step.kind === 'yours' && step.stage.key === s.key ? step.todo : null;
  // The stage this one waits for: the first earlier stage that is not done.
  const blocker = locked ? job.stages.slice(0, index).find((x) => x.status !== 'DONE') : undefined;

  const when = done
    ? `Finished ${shortDate(s.doneAt)}${s.doneBy ? ` by ${s.doneBy.name}` : ''}${timing ? ` · ${timing}` : ''}`
    : s.forecastOn
      ? `Planned for ${shortDate(s.forecastOn)}`
      : active
        ? 'No date planned yet'
        : null;

  return (
    <section
      aria-labelledby="stage-title"
      className={cn(
        'bg-card shadow-card overflow-hidden rounded-xl border',
        active && yours && 'border-primary',
      )}
    >
      {/* header */}
      <div className={cn('space-y-3 p-4', active && yours && 'bg-primary-soft/50')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p
              className={cn(
                'text-xs font-semibold tracking-wide uppercase',
                todo ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {todo ? 'Your turn · ' : ''}Stage {index + 1} of {job.stages.length}
            </p>
            <h2
              id="stage-title"
              className="flex flex-wrap items-center gap-2 text-lg font-semibold"
            >
              {OPS_STAGE_LABEL[s.key]}
              {yours && !todo && <StatusBadge kind="tone" tone="accent" label="Your part" />}
              {active && s.health !== 'NONE' && <HealthChip health={s.health} slips={s.slips} />}
              {done && <StatusBadge kind="tone" tone="success" label="Done" />}
              {done && timing?.endsWith('late') && (
                <StatusBadge kind="tone" tone="warning" label={timing} />
              )}
            </h2>
            {todo && <p className="text-base font-medium">{todo}</p>}
            {when && (
              <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                <CalendarDays className="size-3.5" aria-hidden /> {when}
              </p>
            )}
          </div>

          {s.canAct && !done && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={s.forecastOn ? 'outline' : 'default'}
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
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-muted-foreground text-xs">Team</span>
          <TeamChips stage={s} />
        </div>
      </div>

      {/* body */}
      <div className="space-y-4 border-t p-4">
        {locked && (
          <p className="bg-muted/60 text-muted-foreground flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
            <Lock className="size-4 shrink-0" aria-hidden />
            {blocker
              ? `Opens once ${OPS_STAGE_LABEL[blocker.key]} is done.`
              : 'Opens once the earlier stages are done.'}
          </p>
        )}
        {!done && <p className="text-muted-foreground text-sm">{STAGE_HINT[s.key]}</p>}
        {s.note && <p className="bg-muted rounded-md px-3 py-2 text-sm">“{s.note}”</p>}

        {s.items.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div
                className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full"
                role="progressbar"
                aria-label={`${OPS_STAGE_LABEL[s.key]} progress`}
                aria-valuemin={0}
                aria-valuemax={s.items.length}
                aria-valuenow={ticked}
              >
                <div
                  className="bg-primary h-full rounded-full transition-[width]"
                  style={{ width: `${(ticked / s.items.length) * 100}%` }}
                />
              </div>
              <span className="text-muted-foreground tabular shrink-0 text-xs">
                {ticked} of {s.items.length} done
              </span>
            </div>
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
    </section>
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
        onError: (e) => toast.error(opsErrorMessage(e)),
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
                  onError: (e) => toast.error(opsErrorMessage(e)),
                },
              )
            }
          />
        </div>
      )}
    </li>
  );
}
