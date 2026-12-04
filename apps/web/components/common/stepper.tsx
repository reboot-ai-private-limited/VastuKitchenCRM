import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface StepperStep {
  id: string;
  label: string;
  state: 'done' | 'current' | 'todo';
}

/** A timeline: numbered dots on a line, the label under each. Done steps tick; any step can be opened. */
export function Stepper({
  steps,
  onPick,
  className,
  variant = 'dots',
}: {
  steps: StepperStep[];
  onPick?: (id: string) => void;
  className?: string;
  /** `tabs`: flat tabs with a line under each, the active one green (HR screens). */
  variant?: 'dots' | 'tabs';
}) {
  if (variant === 'tabs')
    return (
      <ol className={cn('flex gap-1 overflow-x-auto', className)} aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s.id} className="min-w-fit flex-1">
            <button
              type="button"
              onClick={() => onPick?.(s.id)}
              aria-current={s.state === 'current' ? 'step' : undefined}
              className={cn(
                'w-full border-b-2 px-3 py-2 text-xs whitespace-nowrap transition-colors',
                s.state === 'current'
                  ? 'border-primary text-foreground font-semibold'
                  : s.state === 'done'
                    ? 'border-primary/40 text-foreground'
                    : 'text-muted-foreground hover:text-foreground border-border',
              )}
            >
              {i + 1}. {s.label}
              {s.state === 'done' && <span className="sr-only"> (done)</span>}
            </button>
          </li>
        ))}
      </ol>
    );
  return (
    <ol className={cn('flex items-start', className)} aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s.id} className="relative flex flex-1 justify-center">
          {i > 0 && (
            <span
              aria-hidden
              className={cn(
                'absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2',
                steps[i - 1]!.state === 'done' ? 'bg-primary' : 'bg-border',
              )}
            />
          )}
          <button
            type="button"
            onClick={() => onPick?.(s.id)}
            aria-current={s.state === 'current' ? 'step' : undefined}
            className="group relative z-10 flex flex-col items-center gap-1.5 px-1 text-center"
          >
            <span
              className={cn(
                'flex size-7 items-center justify-center rounded-full text-xs font-semibold transition-colors',
                s.state === 'done' && 'bg-primary text-primary-foreground',
                s.state === 'current' &&
                  'bg-background border-primary text-primary ring-primary/20 border-2 ring-4',
                s.state === 'todo' && 'bg-muted text-muted-foreground group-hover:bg-accent',
              )}
            >
              {s.state === 'done' ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span
              className={cn(
                'max-w-24 text-xs leading-tight sm:max-w-none sm:text-sm',
                s.state === 'current' ? 'font-semibold' : 'text-muted-foreground',
              )}
            >
              {s.label}
              {s.state === 'done' && <span className="sr-only"> (done)</span>}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
