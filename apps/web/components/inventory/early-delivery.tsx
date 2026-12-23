'use client';

/** Delivering before the project reaches Dispatch: the warning with its reason, and the tag it leaves. */
import type { DeliveryDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

/** A reason the server will take. */
export const earlyOk = (reason: string): boolean => reason.trim().length >= 3;

export function EarlyWarning({ reason, onChange }: { reason: string; onChange: (v: string) => void }) {
  return (
    <div role="alert" className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">This project is not at Dispatch yet. Do you still want to deliver?</p>
      <p className="text-muted-foreground text-xs">
        The delivery is marked “Sent early” and the Admin is told.
      </p>
      <Input
        aria-label="Why is it going early?"
        placeholder="Why is it going early?"
        maxLength={300}
        value={reason}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function SentEarly({ early }: { early: DeliveryDto['early'] }) {
  if (!early) return null;
  return (
    <Badge variant="destructive" title={`${early.by}: ${early.reason}`}>
      Sent early
    </Badge>
  );
}
