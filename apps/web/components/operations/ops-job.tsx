'use client';

import type { OpsProjectDto, OpsStageKey } from '@vastu/contracts';
import { ArrowRight, Clock, Factory, PartyPopper } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useOpsJob, useStartOps } from '@/lib/api/operations';
import { OPS_STAGE_LABEL, nextStep, shortDate } from '@/lib/operations';
import { HealthChip } from './health-chip';
import { type OpsDialog, opsErrorMessage } from './ops-common';
import { CompleteDialog, ForecastDialog, RequirementDialog } from './ops-dialogs';
import { PaymentPanel } from './payment-panel';
import { Requirements } from './requirements';
import { StagePanel } from './stage-panel';
import { StageRail, StageStepperCompact } from './stage-rail';

/**
 * The project's Production tab, laid out as a pipeline:
 *   left   → every stage on one rail (where is the job, who is late)
 *   middle → the selected stage, opened on the viewer's own stage (what exactly do I do now)
 *   right  → job-wide things: payments and additional requirements
 * Columns follow the tab's own width (container queries), so it stacks inside narrow layouts.
 * The selected stage lives in `?stage=` so it can be linked to.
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
  const [dialog, setDialog] = useState<OpsDialog>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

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
                  onError: (e) => toast.error(opsErrorMessage(e)),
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
      <div className="grid gap-4 p-4 lg:grid-cols-[14rem_1fr]">
        <Skeleton className="h-72 w-full" />
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );

  const job = q.data;
  const step = nextStep(job.stages);
  const wanted = params.get('stage');
  const selectedKey: OpsStageKey =
    job.stages.find((s) => s.key === wanted)?.key ??
    step.stage?.key ??
    job.stages[job.stages.length - 1]!.key;
  const selected = job.stages.find((s) => s.key === selectedKey)!;
  const select = (key: OpsStageKey) => {
    const next = new URLSearchParams(params.toString());
    next.set('stage', key);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const payStage = job.stages.find((s) => s.key === 'PAYMENT');

  // Run from the To-dos tab: the stages are there, so only money and site requirements stay here.
  if (job.fromTodos)
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
        <p className="bg-muted/60 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-sm">
          The work on this project is ticked off in its to-dos. Payments and extra requirements stay
          here.
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.replace(`${pathname}?tab=todos`, { scroll: false })}
          >
            Open to-dos <ArrowRight />
          </Button>
        </p>
        {job.money && (
          <PaymentPanel
            projectId={projectId}
            money={job.money}
            canClear={false}
            onClear={() => {}}
          />
        )}
        <Requirements job={job} onRaise={() => setDialog({ kind: 'requirement' })} />
        {dialog?.kind === 'requirement' && (
          <RequirementDialog projectId={projectId} onClose={() => setDialog(null)} />
        )}
      </div>
    );

  return (
    <div className="@container p-4">
      <div className="grid items-start gap-4 @3xl:grid-cols-[14rem_minmax(0,1fr)] @6xl:grid-cols-[14rem_minmax(0,1fr)_20rem] @3xl:gap-6">
        <aside className="hidden @3xl:sticky @3xl:top-0 @3xl:row-span-2 @3xl:block">
          <StageRail stages={job.stages} selected={selectedKey} onSelect={select} />
        </aside>
        <div className="@3xl:hidden">
          <StageStepperCompact stages={job.stages} selected={selectedKey} onSelect={select} />
        </div>

        <div className="min-w-0 space-y-3">
          <StatusStrip job={job} selected={selectedKey} onSelect={select} />
          <StagePanel job={job} stage={selected} onDialog={setDialog} />
        </div>

        <div className="min-w-0 space-y-4 @6xl:sticky @6xl:top-0">
          {job.money && (
            <PaymentPanel
              projectId={projectId}
              money={job.money}
              canClear={payStage?.status === 'ACTIVE' && payStage.canAct}
              onClear={() => payStage && setDialog({ kind: 'complete', stage: payStage })}
            />
          )}
          <Requirements job={job} onRaise={() => setDialog({ kind: 'requirement' })} />
        </div>
      </div>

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

/**
 * One line above the panel, only when it adds something the panel does not already say:
 * the viewer's own stage when they are looking at another one, what the job is waiting on, or
 * that it is handed over.
 */
function StatusStrip({
  job,
  selected,
  onSelect,
}: {
  job: OpsProjectDto;
  selected: OpsStageKey;
  onSelect: (key: OpsStageKey) => void;
}) {
  const step = nextStep(job.stages);

  if (step.kind === 'done')
    return (
      <div className="bg-success-soft text-success flex items-center gap-3 rounded-xl px-4 py-3">
        <PartyPopper className="size-5 shrink-0" aria-hidden />
        <p className="font-medium">
          Handed over{step.stage?.doneAt ? ` on ${shortDate(step.stage.doneAt)}` : ''}. All done.
        </p>
      </div>
    );

  const stage = job.stages.find((s) => s.key === step.stage.key)!;
  if (step.kind === 'yours') {
    if (stage.key === selected) return null; // the panel itself says it
    return (
      <div className="border-primary bg-primary-soft flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-l-4 px-4 py-2.5">
        <p className="min-w-0 flex-1 text-sm">
          <span className="text-primary font-semibold">
            Your turn · {OPS_STAGE_LABEL[stage.key]}:
          </span>{' '}
          {step.todo}
        </p>
        <Button size="sm" variant="ghost" onClick={() => onSelect(stage.key)}>
          Go <ArrowRight />
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-muted/60 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-2.5">
      <Clock className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 text-sm">
        <span className="text-muted-foreground">Nothing for you right now. Waiting on </span>
        <button
          type="button"
          className="font-semibold underline-offset-2 hover:underline"
          onClick={() => onSelect(stage.key)}
        >
          {OPS_STAGE_LABEL[stage.key]}
        </button>
        {stage.owner ? ` (${stage.owner.name})` : ' (nobody assigned yet)'}
        {stage.forecastOn ? ` · planned ${shortDate(stage.forecastOn)}` : ''}
      </p>
      <HealthChip health={stage.health} slips={stage.slips} />
    </div>
  );
}
