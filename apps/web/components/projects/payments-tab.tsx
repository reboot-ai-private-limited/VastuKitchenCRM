'use client';

import { PaymentPanel } from '@/components/operations/payment-panel';
import { ValueHistory } from '@/components/operations/value-history';
import { useOpsJob } from '@/lib/api/operations';
import { useProjectTodos } from '@/lib/api/todos';
import { formatINR } from '@/lib/format';

/** The project's money in one place: value, receipts and what extra requirements are charged. */
export function PaymentsTab({
  projectId,
  onOpenTodo,
}: {
  projectId: string;
  onOpenTodo: (todoId: string) => void;
}) {
  const job = useOpsJob(projectId);
  const todos = useProjectTodos(projectId, false);
  const charged = (todos.data ?? []).filter((t) => t.charge != null);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <ValueHistory projectId={projectId} />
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
      {charged.length > 0 && (
        <section aria-label="Extra charges" className="bg-card space-y-2 rounded-xl border p-3">
          <h2 className="font-semibold">Extra charges</h2>
          <ul className="divide-y rounded-lg border text-sm">
            {charged.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onOpenTodo(t.id)}
                  className="hover:bg-muted flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
                >
                  <span className="min-w-0 truncate underline">{t.title}</span>
                  <span className="tabular font-semibold">{formatINR(t.charge ?? 0)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
