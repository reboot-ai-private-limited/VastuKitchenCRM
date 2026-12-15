'use client';

import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import { useOrphanCustomers, useRemoveOrphanCustomer } from '@/lib/api/customers';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { formatPhone } from '@/lib/leads';

/** The button that removes one customer account that has no lead (Admin). Asks first. */
export function RemoveOrphanButton({ id, name, onRemoved }: { id: string; name: string; onRemoved?: () => void }) {
  const remove = useRemoveOrphanCustomer();
  return (
    <ConfirmButton
      title={`Remove the customer account ${name}?`}
      description="They have no lead and no project. The account is deleted and its phone number is free again. This cannot be undone."
      confirmLabel="Remove"
      onConfirm={() =>
        remove.mutate(id, {
          onSuccess: () => (toast.success('Customer account removed'), onRemoved?.()),
          onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not remove. Please try again.'),
        })
      }
    >
      <Button size="sm" variant="outline" disabled={remove.isPending}>
        <Trash2 /> Remove
      </Button>
    </ConfirmButton>
  );
}

/** Admin only: customer accounts with no lead, which the list above cannot show. */
export function OrphanCustomers() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const q = useOrphanCustomers(isAdmin);
  if (!isAdmin || !q.data?.length) return null;
  return (
    <section className="bg-card mt-6 space-y-2 rounded-xl border p-4">
      <div>
        <h2 className="text-sm font-semibold">Accounts with no lead ({q.data.length})</h2>
        <p className="text-muted-foreground text-xs">
          These are customer accounts no lead points at, so they are not in the list. They still hold their phone number.
        </p>
      </div>
      <ul className="divide-y text-sm">
        {q.data.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{c.name}</p>
              <p className="text-muted-foreground text-xs">
                {formatPhone(c.phone)} · created {formatDate(c.createdAt)}
              </p>
            </div>
            <RemoveOrphanButton id={c.id} name={c.name} />
          </li>
        ))}
      </ul>
    </section>
  );
}
