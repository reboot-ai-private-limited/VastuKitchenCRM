'use client';

import { PAYMENT_MODES, type OpsMoneyDto, type PaymentMode } from '@vastu/contracts';
import { CheckCircle2, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useRecordPayment, useRemovePayment, useSetOrderValue } from '@/lib/api/operations';
import { formatINR } from '@/lib/format';
import { parseRupees } from '@/lib/hr';
import { PAYMENT_MODE_LABEL, shortDate, todayIso } from '@/lib/operations';
import { cn } from '@/lib/utils';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/**
 * Money on the job (Admin, Accounts, Sales only): order value, every receipt (part or full, any
 * mode), paid vs balance, and whether Accounts has cleared it for dispatch.
 */
export function PaymentPanel({
  projectId,
  money,
  canClear,
  onClear,
}: {
  projectId: string;
  money: OpsMoneyDto;
  /** The Payment stage is open (the factory is done) and the viewer may clear it. */
  canClear: boolean;
  onClear: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editingValue, setEditingValue] = useState(false);
  const remove = useRemovePayment(projectId);
  const pct =
    money.orderValue && money.orderValue > 0
      ? Math.min(100, Math.round((money.paid / (money.orderValue + money.extras)) * 100))
      : null;

  return (
    <section aria-labelledby="pay-title" className="bg-card space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="pay-title" className="flex items-center gap-2 font-semibold">
          <Wallet className="size-4" aria-hidden /> Payments
          {money.clearedForDispatch && (
            <span className="bg-success-soft text-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
              <CheckCircle2 className="size-3.5" aria-hidden /> Cleared for dispatch
            </span>
          )}
        </h2>
        {money.canEdit && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add payment
            </Button>
            {canClear && !money.clearedForDispatch && (
              <Button size="sm" onClick={onClear}>
                Clear for dispatch
              </Button>
            )}
          </div>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div className="bg-muted/50 rounded-lg p-2">
          <dt className="text-muted-foreground flex items-center gap-1 text-xs">
            Order value
            {money.canEdit && (
              <button
                type="button"
                aria-label="Change order value"
                className="hover:text-foreground"
                onClick={() => setEditingValue(true)}
              >
                <Pencil className="size-3" />
              </button>
            )}
          </dt>
          <dd className="tabular font-semibold">
            {money.orderValue === null ? 'Not set' : formatINR(money.orderValue)}
            {money.extras > 0 && (
              <span className="text-muted-foreground block text-xs font-normal">
                + {formatINR(money.extras)} extras
              </span>
            )}
          </dd>
        </div>
        <div className="bg-success-soft/50 rounded-lg p-2">
          <dt className="text-muted-foreground text-xs">Received</dt>
          <dd className="tabular text-success font-semibold">{formatINR(money.paid)}</dd>
        </div>
        <div className={cn('rounded-lg p-2', money.balance ? 'bg-warning-soft/50' : 'bg-muted/50')}>
          <dt className="text-muted-foreground text-xs">Due</dt>
          <dd className="tabular font-semibold">
            {money.balance === null ? '—' : formatINR(money.balance)}
          </dd>
        </div>
      </dl>
      {pct !== null && (
        <div
          className="bg-muted h-1.5 overflow-hidden rounded-full"
          role="progressbar"
          aria-label="Paid"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="bg-success h-full rounded-full" style={{ width: `${pct}%` }} />
        </div>
      )}

      {money.orderValue === null && money.canEdit && (
        <Button size="sm" onClick={() => setEditingValue(true)}>
          Set order value
        </Button>
      )}

      {money.payments.length === 0 ? (
        <p className="text-muted-foreground text-sm">No payment recorded yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {money.payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="tabular w-16 shrink-0 text-xs">{shortDate(p.paidOn)}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{PAYMENT_MODE_LABEL[p.mode]}</span>
                {p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}
                {p.note && <span className="text-muted-foreground block text-xs">{p.note}</span>}
              </span>
              <span className="tabular font-semibold">{formatINR(p.amount)}</span>
              {money.canEdit && (
                <ConfirmButton
                  title={`Remove the ${formatINR(p.amount)} payment?`}
                  description={`${PAYMENT_MODE_LABEL[p.mode]} on ${shortDate(p.paidOn)}. Use this only for a payment entered by mistake.`}
                  onConfirm={() =>
                    remove.mutate(p.id, {
                      onSuccess: () => toast.success('Payment removed'),
                      onError: (e) => toast.error(message(e)),
                    })
                  }
                >
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove payment of ${formatINR(p.amount)}`}
                    disabled={remove.isPending}
                  >
                    <Trash2 />
                  </Button>
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {money.clearedForDispatch && (
        <p className="text-muted-foreground text-xs">
          Cleared {shortDate(money.clearedForDispatch.at)}
          {money.clearedForDispatch.by ? ` by ${money.clearedForDispatch.by.name}` : ''}
          {money.clearedForDispatch.note ? ` · “${money.clearedForDispatch.note}”` : ''}
        </p>
      )}

      {adding && (
        <AddPaymentDialog projectId={projectId} money={money} onClose={() => setAdding(false)} />
      )}
      {editingValue && (
        <OrderValueDialog
          projectId={projectId}
          money={money}
          onClose={() => setEditingValue(false)}
        />
      )}
    </section>
  );
}

function AddPaymentDialog({
  projectId,
  money,
  onClose,
}: {
  projectId: string;
  money: OpsMoneyDto;
  onClose: () => void;
}) {
  const record = useRecordPayment(projectId);
  const [amount, setAmount] = useState(
    money.balance && money.balance > 0 ? String(money.balance) : '',
  );
  const [mode, setMode] = useState<PaymentMode | ''>('');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseRupees(amount);
    if (!parsed.ok) return setError(parsed.error);
    if (parsed.value <= 0) return setError('Enter the amount received.');
    if (!mode) return setError('Choose how it was paid.');
    setError(null);
    record.mutate(
      {
        amount: parsed.value,
        mode,
        paidOn,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: () => {
          toast.success(`${formatINR(parsed.value)} recorded`);
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !record.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add payment</DialogTitle>
            <DialogDescription>
              Part or full. Due now:{' '}
              {money.balance === null ? 'order value not set' : formatINR(money.balance)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pay-amount">Amount (₹) *</Label>
              <Input
                id="pay-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-mode">Paid by *</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as PaymentMode)}>
                <SelectTrigger id="pay-mode" className="w-full">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_MODE_LABEL[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-date">Received on</Label>
              <Input
                id="pay-date"
                type="date"
                max={todayIso()}
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-ref">Reference</Label>
              <Input
                id="pay-ref"
                placeholder="UTR / cheque no."
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-note">Note</Label>
            <Input
              id="pay-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={record.isPending}>
              {record.isPending ? 'Saving…' : 'Record payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OrderValueDialog({
  projectId,
  money,
  onClose,
}: {
  projectId: string;
  money: OpsMoneyDto;
  onClose: () => void;
}) {
  const save = useSetOrderValue(projectId);
  const [value, setValue] = useState(money.orderValue === null ? '' : String(money.orderValue));
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseRupees(value);
            if (!parsed.ok) return setError(parsed.error);
            save.mutate(parsed.value, {
              onSuccess: () => {
                toast.success('Order value saved');
                onClose();
              },
              onError: (err) => setError(message(err)),
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Order value</DialogTitle>
            <DialogDescription>What the customer owes in total for this project.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Order value in rupees"
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
