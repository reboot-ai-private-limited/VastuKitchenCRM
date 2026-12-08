'use client';

import { PaymentPanel } from '@/components/operations/payment-panel';
import { ValueHistory } from '@/components/operations/value-history';
import { useOpsJob } from '@/lib/api/operations';

/** The project's money in one place: value, receipts and what extra requirements are charged. */
export function PaymentsTab({
  projectId,
  onOpenTodo,
}: {
  projectId: string;
  onOpenTodo: (todoId: string) => void;
}) {
  const job = useOpsJob(projectId);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <ValueHistory projectId={projectId} onOpenTodo={onOpenTodo} />
      {/* Clearing for dispatch stays on its to-do, where it is due. */}
      {job.data?.money && (
        <PaymentPanel
          projectId={projectId}
          money={job.data.money}
          canClear={false}
          onClear={() => {}}
          totals={false}
        />
      )}
    </div>
  );
}
