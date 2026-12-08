'use client';

import type { ProjectValueDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useAddValue, useProjectValue } from '@/lib/api/operations';
import { formatINR } from '@/lib/format';
import { shortDate, todayIso } from '@/lib/operations';

const money = (n: number | null) => (n === null ? 'Not set' : formatINR(n));

/** Project value as a history of amounts, with total, received and due. Hidden without access. */
export function ValueHistory({
  projectId,
  onOpenTodo,
}: {
  projectId: string;
  onOpenTodo?: (todoId: string) => void;
}) {
  const q = useProjectValue(projectId);
  const [adding, setAdding] = useState(false);
  const v: ProjectValueDto | undefined = q.data;
  if (!v) return null;
  const rows = [
    ...(v.startingValue ? [{ id: 'start', label: 'Starting value', amount: v.startingValue }] : []),
    ...v.entries.map((e) => ({
      id: e.id,
      label: [shortDate(e.on), e.note, e.byName].filter(Boolean).join(' · '),
      amount: e.amount,
    })),
  ];
  const charges = v.charges ?? [];

  return (
    <section aria-label="Project value" className="bg-card space-y-3 rounded-xl border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Project value</h3>
        {v.canEdit && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus /> Add amount
          </Button>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        {(
          [
            ['Total', money(v.total)],
            ['Received', formatINR(v.received)],
            ['Due', v.due === null ? '—' : formatINR(v.due)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="bg-muted/50 rounded-lg p-2">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="tabular font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {rows.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-muted-foreground min-w-0">{r.label}</span>
              <span className="tabular font-semibold">{formatINR(r.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {charges.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-muted-foreground text-xs font-semibold uppercase">
            Extra requirements · {formatINR(v.extras)}
          </h4>
          <ul className="divide-y rounded-lg border text-sm">
            {charges.map((c, i) => (
              <li key={`${c.todoId}-${i}`} className="flex items-start gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  {c.removed || !onOpenTodo ? (
                    <p className="font-medium">{c.title}</p>
                  ) : (
                    <button
                      type="button"
                      className="font-medium underline"
                      onClick={() => onOpenTodo(c.todoId)}
                    >
                      {c.title}
                    </button>
                  )}
                  {c.description && <p>{c.description}</p>}
                  <p className="text-muted-foreground text-xs">
                    {[c.on && shortDate(c.on), c.byName].filter(Boolean).join(' · ')}
                    {c.removed &&
                      ` · Removed ${shortDate(c.removed.on)}${c.removed.byName ? ` by ${c.removed.byName}` : ''}`}
                  </p>
                </div>
                <span
                  className={`tabular font-semibold ${c.removed ? 'text-muted-foreground line-through' : ''}`}
                >
                  {formatINR(c.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding && <AddAmountDialog projectId={projectId} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddAmountDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const add = useAddValue(projectId);
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount.replace(/[,\s₹]/g, ''));
    if (!Number.isInteger(n) || n === 0) return setError('Enter the amount in whole rupees.');
    if (n < 0 && !note.trim()) return setError('Say why the value is going down.');
    setError(null);
    add.mutate(
      { amount: n, on, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          toast.success('Value updated');
          onClose();
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : 'Couldn’t save.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !add.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add to the project value</DialogTitle>
            <DialogDescription>
              Use a minus sign for a discount or reduction, and say why.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="value-amount">Amount (₹) *</Label>
              <Input id="value-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="value-on">Date</Label>
              <Input id="value-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="value-note">Note</Label>
            <Input
              id="value-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={add.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? 'Saving…' : 'Add'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
