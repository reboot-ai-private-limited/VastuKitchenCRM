'use client';

import type { OpsStageDto, OpsStageKey } from '@vastu/contracts';
import { Check, ChevronDown, Lock } from 'lucide-react';
import { useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { HEALTH_META, OPS_STAGE_LABEL, punctuality, shortDate } from '@/lib/operations';
import { cn } from '@/lib/utils';

/** One short line under each stage name: when it finished, when it is planned, or who is missing. */
function railMeta(s: OpsStageDto): { text: string; tone: 'muted' | 'warning' | 'danger' } {
  if (s.status === 'DONE') {
    const timing = punctuality(s.forecastOn, s.doneAt);
    return {
      text: `${shortDate(s.doneAt)}${timing && timing !== 'on time' ? ` · ${timing}` : ''}`,
      tone: timing?.endsWith('late') ? 'warning' : 'muted',
    };
  }
  if (s.team.length === 0) return { text: 'Nobody assigned', tone: 'warning' };
  if (s.status === 'ACTIVE') {
    if (!s.forecastOn) return { text: 'No date planned', tone: 'warning' };
    const health = HEALTH_META[s.health];
    return {
      text: `${shortDate(s.forecastOn)} · ${health.label.toLowerCase()}`,
      tone: s.health === 'LATE' ? 'danger' : s.health === 'AT_RISK' ? 'warning' : 'muted',
    };
  }
  return {
    text: s.forecastOn ? `Planned ${shortDate(s.forecastOn)}` : 'Not started',
    tone: 'muted',
  };
}

function StageDot({ stage: s, selected }: { stage: OpsStageDto; selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2',
        s.status === 'DONE' && 'border-primary bg-primary text-primary-foreground',
        s.status === 'ACTIVE' &&
          (s.health === 'LATE'
            ? 'border-danger bg-background text-danger'
            : 'border-primary bg-background text-primary'),
        s.status === 'LOCKED' && 'border-border bg-muted text-muted-foreground',
        selected && 'ring-primary/25 ring-4',
      )}
    >
      {s.status === 'DONE' ? (
        <Check className="size-3.5" />
      ) : s.status === 'LOCKED' ? (
        <Lock className="size-3" />
      ) : (
        <span className="size-2 rounded-full bg-current" />
      )}
    </span>
  );
}

/**
 * The job's stages top to bottom, joined by a line that is filled up to the open stage. The only
 * stage list on the tab: clicking a stage shows it in the panel next to it.
 */
export function StageRail({
  stages,
  selected,
  onSelect,
}: {
  stages: OpsStageDto[];
  selected: OpsStageKey;
  onSelect: (key: OpsStageKey) => void;
}) {
  return (
    <nav aria-label="Production stages">
      <ol>
        {stages.map((s, i) => {
          const meta = railMeta(s);
          const isSelected = s.key === selected;
          const last = i === stages.length - 1;
          return (
            <li key={s.key} className="relative">
              {!last && (
                <span
                  aria-hidden
                  className={cn(
                    'absolute top-8 -bottom-2 left-6 w-0.5 -translate-x-1/2',
                    s.status === 'DONE' ? 'bg-primary' : 'bg-border',
                  )}
                />
              )}
              <button
                type="button"
                onClick={() => onSelect(s.key)}
                aria-current={isSelected ? 'step' : undefined}
                className={cn(
                  'hover:bg-muted/60 flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                  isSelected && 'bg-muted',
                )}
              >
                <StageDot stage={s} selected={isSelected} />
                <span className="min-w-0 flex-1 pb-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        'truncate text-sm',
                        s.status === 'LOCKED' ? 'text-muted-foreground' : 'font-medium',
                        isSelected && 'text-foreground font-semibold',
                      )}
                    >
                      {OPS_STAGE_LABEL[s.key]}
                    </span>
                    {s.canAct && s.status !== 'DONE' && (
                      <span className="bg-primary-soft text-primary rounded px-1 text-[0.625rem] font-semibold tracking-wide uppercase">
                        You
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'block truncate text-xs',
                      meta.tone === 'muted' && 'text-muted-foreground',
                      meta.tone === 'warning' && 'text-warning',
                      meta.tone === 'danger' && 'text-danger',
                    )}
                  >
                    {meta.text}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Narrow screens: "Step 4 of 8 · Factory" with a dot per stage; tapping opens the full rail in a
 * bottom sheet.
 */
export function StageStepperCompact({
  stages,
  selected,
  onSelect,
}: {
  stages: OpsStageDto[];
  selected: OpsStageKey;
  onSelect: (key: OpsStageKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const index = stages.findIndex((s) => s.key === selected);
  const done = stages.filter((s) => s.status === 'DONE').length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-card flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left"
        aria-haspopup="dialog"
      >
        <span className="min-w-0 flex-1">
          <span className="text-muted-foreground block text-xs">
            Stage {index + 1} of {stages.length} · {done} done
          </span>
          <span className="block truncate font-semibold">{OPS_STAGE_LABEL[selected]}</span>
          <span className="mt-1.5 flex gap-1" aria-hidden>
            {stages.map((s) => (
              <span
                key={s.key}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  s.status === 'DONE' && 'bg-primary',
                  s.status === 'ACTIVE' && (s.health === 'LATE' ? 'bg-danger' : 'bg-primary/50'),
                  s.status === 'LOCKED' && 'bg-muted',
                  s.key === selected && 'ring-primary ring-1 ring-offset-1',
                )}
              />
            ))}
          </span>
        </span>
        <span className="text-primary flex items-center gap-1 text-xs font-medium">
          All stages <ChevronDown className="size-4" aria-hidden />
        </span>
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto pb-6">
          <SheetHeader>
            <SheetTitle>Production stages</SheetTitle>
          </SheetHeader>
          <div className="px-2">
            <StageRail
              stages={stages}
              selected={selected}
              onSelect={(key) => {
                onSelect(key);
                setOpen(false);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
