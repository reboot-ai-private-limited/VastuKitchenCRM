'use client';

import type { ProposalDto } from '@vastu/contracts';
import { toast } from 'sonner';
import { ProductInterestPicker } from '@/components/leads/product-interest-picker';
import { ApiError } from '@/lib/api/client';
import { useSetProposalTypes } from '@/lib/api/proposals';

/** What the proposal is for (one or several). Only a label, so it can be changed after sending. */
export function ProposalTypes({ proposal }: { proposal: ProposalDto }) {
  const save = useSetProposalTypes(proposal.id);
  return (
    <section className="bg-card shadow-card space-y-2 rounded-xl border p-4">
      <h2 className="font-semibold">Type</h2>
      <ProductInterestPicker
        placeholder="Select types"
        value={proposal.productTypes}
        disabled={save.isPending}
        onChange={(productTypes) =>
          save.mutate(productTypes, {
            onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.'),
          })
        }
      />
    </section>
  );
}
