'use client';

import type { CustomerDto } from '@vastu/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ProductInterestPicker } from '@/components/leads/product-interest-picker';
import { ApiError } from '@/lib/api/client';
import { useUpdateLead } from '@/lib/api/leads';
import { useProductTypes } from '@/lib/api/product-types';

/** The customer's tags are their lead's product interests, so editing them edits the lead. */
export function CustomerTags({ customer, canEdit }: { customer: CustomerDto; canEdit: boolean }) {
  const { label } = useProductTypes();
  const update = useUpdateLead(customer.leadId ?? '');
  const qc = useQueryClient();

  return (
    <section aria-label="Product tags" className="space-y-3">
      <h2 className="text-sm font-semibold">Interested in</h2>
      <div className="bg-card shadow-card rounded-xl border p-4">
        {canEdit && customer.leadId ? (
          <ProductInterestPicker
            placeholder="Add product tags"
            value={customer.productTypes}
            disabled={update.isPending}
            onChange={(productsOfInterest) =>
              update.mutate(
                { productsOfInterest },
                {
                  onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
                  onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.'),
                },
              )
            }
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            {customer.productTypes.map(label).join(', ') || 'No product tags.'}
          </p>
        )}
      </div>
    </section>
  );
}
