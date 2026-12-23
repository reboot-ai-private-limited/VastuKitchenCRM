'use client';

import type { TodoDto } from '@vastu/contracts';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * Ticking "Design approved" approves the project's design and opens production, so it asks first.
 * `guard(todo, done, go)` runs `go` at once for anything else; render `dialog` once.
 */
export function useDesignApproval() {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const guard = (todo: Pick<TodoDto, 'system' | 'completed'>, done: boolean, go: () => void) => {
    if (done && todo.system?.approvesDesign && !todo.completed) setPending(() => go);
    else go();
  };
  const dialog = (
    <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve the design?</DialogTitle>
          <DialogDescription>
            This approves the design and opens production. The next steps become ready for their
            teams.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPending(null)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              pending?.();
              setPending(null);
            }}
          >
            Approve design
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { guard, dialog };
}

/** Ticking Dispatch done while something ordered has not reached the customer asks first. Only a warning. */
export function useUndeliveredCheck(outstanding: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const check = (todo: Pick<TodoDto, 'system' | 'completed'>, done: boolean, go: () => void) => {
    if (done && todo.system?.gatePass && !todo.completed && outstanding) setPending(() => go);
    else go();
  };
  const dialog = (
    <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Not fully delivered</DialogTitle>
          <DialogDescription>
            Some ordered items have not reached the customer yet. Mark Dispatch done anyway?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPending(null)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              pending?.();
              setPending(null);
            }}
          >
            Mark done anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { check, dialog };
}
