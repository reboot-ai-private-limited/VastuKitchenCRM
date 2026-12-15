'use client';

import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import { useRemoveCustomer } from '@/lib/api/customers';

/** Removes a customer account that has no lead and no project (Admin). Asks first. */
export function RemoveCustomerButton({ id, name, onRemoved }: { id: string; name: string; onRemoved?: () => void }) {
  const remove = useRemoveCustomer();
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
