'use client';

import { toast } from 'sonner';
import { useBankDraft } from '../onboarding/bank-compliance';
import { ErrorBanner, InlineEdit, StepFooter } from '../onboarding/step-kit';

/** Bank, statutory numbers and overtime: the onboarding section, in place, with Cancel and Save. */
export function BankEditor({ worker, userId, onDone, onCancel }: { worker: boolean; userId: string; onDone: () => void; onCancel: () => void }) {
  const bank = useBankDraft(userId, worker);
  return (
    <InlineEdit onCancel={onCancel}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void bank.save().then((ok) => {
            if (!ok) return;
            toast.success('Saved');
            onDone();
          });
        }}
      >
        {bank.node}
        <ErrorBanner text={bank.banner} />
        <StepFooter busy={false} />
      </form>
    </InlineEdit>
  );
}
