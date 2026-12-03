import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface StepperStep {
  id: string;
  label: string;
  state: 'done' | 'current' | 'todo';
}

/** 1-2-3 progress: numbered, done steps tick, any step can be opened. */
export function Stepper({
  steps,
  onPick,
  className,
}: {
  steps: StepperStep[];
  onPick?: (id: string) => void;
  className?: string;
}) {
  return (
    <ol
      className={cn('flex flex-wrap gap-x-1 gap-y-2 sm:flex-nowrap sm:gap-x-2', className)}
      aria-label="Steps"
    >
      {steps.map((s, i) => (
        <li key={s.id} className="min-w-0 sm:flex-1">
          <button
            type="button"
            onClick={() => onPick?.(s.id)}
            aria-current={s.state === 'current' ? 'step' : undefined}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors',
              s.state === 'current'
                ? 'border-primary bg-primary/5 font-semibold'
                : 'hover:bg-accent/50',
            )}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                s.state === 'done' && 'bg-primary text-primary-foreground',
                s.state === 'current' && 'border-primary text-primary border-2',
                s.state === 'todo' && 'bg-muted text-muted-foreground',
              )}
            >
              {s.state === 'done' ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn('truncate', s.state === 'todo' && 'text-muted-foreground')}>
              {s.label}
            </span>
            {s.state === 'done' && <span className="sr-only">(done)</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}
