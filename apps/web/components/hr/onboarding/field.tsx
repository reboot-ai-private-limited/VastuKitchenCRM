import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';

/** A labelled form control with an optional hint and error. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      {children}
      {error ? (
        <p className="text-danger text-xs">{error}</p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

/** What every step needs: who it is for, how to move on, how to jump. */
export interface StepProps {
  userId: string;
  next: () => void;
  back: () => void;
}
