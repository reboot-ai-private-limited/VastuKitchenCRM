'use client';

import { INDIA_STATES, stateLabel, type CustomerBillingDto } from '@vastu/contracts';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useCustomerBilling, useSaveCustomerBilling } from '@/lib/api/customers';
import { useAuth } from '@/lib/auth';

/** GST and billing details: read-only for everyone, changed by Admin and Accounts. */
export function CustomerBilling({ id }: { id: string }) {
  const { user } = useAuth();
  const q = useCustomerBilling(id);
  const [editing, setEditing] = useState(false);
  const canEdit = user?.role === 'ADMIN' || user?.role === 'ACCOUNTS';
  const b = q.data;

  return (
    <section aria-label="GST and billing" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">GST and billing</h2>
        {canEdit && b && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
        )}
      </div>
      <div className="bg-card shadow-card rounded-xl border p-4">
        {q.isError ? (
          <p className="text-muted-foreground text-sm">Couldn’t load the billing details.</p>
        ) : !b ? (
          <Skeleton className="h-12 w-full" />
        ) : !b.updatedAt ? (
          <p className="text-muted-foreground text-sm">No GST or billing details entered yet.</p>
        ) : (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Field label="Billing name" value={b.billingName} />
            <Field label="GSTIN" value={b.gstin} />
            <Field label="Billing address" value={b.address} />
            <Field label="State and pincode" value={[stateLabel(b.state), b.pincode].filter(Boolean).join(' · ')} />
          </dl>
        )}
      </div>
      {editing && b && <BillingDialog id={id} billing={b} onClose={() => setEditing(false)} />}
    </section>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="whitespace-pre-line">{value || '—'}</dd>
    </div>
  );
}

function BillingDialog({ id, billing, onClose }: { id: string; billing: CustomerBillingDto; onClose: () => void }) {
  const save = useSaveCustomerBilling(id);
  const [form, setForm] = useState({
    billingName: billing.billingName ?? '',
    gstin: billing.gstin ?? '',
    address: billing.address ?? '',
    state: billing.state ?? '',
    pincode: billing.pincode ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: 'billingName' | 'gstin' | 'address' | 'pincode', label: string, max: number) => (
    <div className="space-y-1.5">
      <Label htmlFor={`bill-${key}`}>{label}</Label>
      <Input id={`bill-${key}`} value={form[key]} maxLength={max} onChange={(e) => set(key, e.target.value)} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>GST and billing</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            save.mutate(
              { ...form, state: (form.state || null) as never },
              {
                onSuccess: () => {
                  toast.success('Billing details saved');
                  onClose();
                },
                onError: (er) =>
                  setError(
                    er instanceof ApiError
                      ? Object.values(er.fieldErrors)[0] ?? er.message
                      : 'Couldn’t save.',
                  ),
              },
            );
          }}
        >
          {text('billingName', 'Billing name', 160)}
          {text('gstin', 'GSTIN', 15)}
          {text('address', 'Billing address', 500)}
          <div className="space-y-1.5">
            <Label htmlFor="bill-state">State</Label>
            <select id="bill-state" className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm" value={form.state} onChange={(e) => set('state', e.target.value)}>
              <option value="">Not given</option>
              {INDIA_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          {text('pincode', 'Pincode', 6)}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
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
