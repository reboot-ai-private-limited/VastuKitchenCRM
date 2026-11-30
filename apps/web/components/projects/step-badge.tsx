'use client';

import { PROJECT_STEP_HELP, PROJECT_STEP_LABEL, type ProjectStep } from '@vastu/contracts';
import {
  Calculator,
  CheckCircle2,
  ClipboardList,
  Factory,
  Handshake,
  Package,
  PenTool,
  Truck,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const ICON: Record<ProjectStep, LucideIcon> = {
  DESIGN: PenTool,
  FINAL_ESTIMATE: Calculator,
  PRODUCTION_LISTS: ClipboardList,
  MATERIAL: Package,
  FACTORY: Factory,
  PAYMENT: Wallet,
  DISPATCH: Truck,
  INSTALLATION: Wrench,
  HANDOVER: Handshake,
  HANDED_OVER: CheckCircle2,
};

const TONE: Record<ProjectStep, string> = {
  DESIGN: 'bg-violet-soft text-violet',
  FINAL_ESTIMATE: 'bg-info-soft text-info',
  PRODUCTION_LISTS: 'bg-info-soft text-info',
  MATERIAL: 'bg-info-soft text-info',
  FACTORY: 'bg-orange-soft text-orange',
  PAYMENT: 'bg-warning-soft text-warning',
  DISPATCH: 'bg-primary-soft text-primary-hover',
  INSTALLATION: 'bg-primary-soft text-primary-hover',
  HANDOVER: 'bg-success-soft text-success',
  HANDED_OVER: 'bg-neutral-soft text-neutral',
};

/**
 * A project's status: the one step it is at, with an icon (never colour alone), turning red with
 * "Late" when that step is past its planned date. Hover or focus explains the step in plain words.
 */
export function StepBadge({
  step,
  late = false,
  className,
}: {
  step: ProjectStep;
  late?: boolean;
  className?: string;
}) {
  const Icon = ICON[step];
  const lateNow = late && step !== 'HANDED_OVER';
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className={cn(
              'focus-visible:ring-ring inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-2',
              lateNow ? 'bg-danger-soft text-danger' : TONE[step],
              className,
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {PROJECT_STEP_LABEL[step]}
            {lateNow && <span className="font-semibold">· Late</span>}
          </span>
        </TooltipTrigger>
        <TooltipContent>{PROJECT_STEP_HELP[step]}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
