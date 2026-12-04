'use client';

import type { AssistantApprovalStatus, AssistantPendingApprovalDto } from '@vastu/contracts';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  useConfirmAssistantApproval,
  useRejectAssistantApproval,
} from '@/lib/api/assistant';

const STATUS_LABEL: Record<AssistantApprovalStatus, string> = {
  PENDING: 'Waiting',
  APPROVED: 'Approved',
  EXECUTED: 'Done',
  REJECTED: 'Cancelled',
  EXPIRED: 'Expired',
  FAILED: 'Failed',
  UNKNOWN: 'Checking…',
};

export function ApprovalCard({ approval }: { approval: AssistantPendingApprovalDto }) {
  const confirm = useConfirmAssistantApproval();
  const reject = useRejectAssistantApproval();
  const busy = confirm.isPending || reject.isPending;
  const isPending = approval.status === 'PENDING';

  return (
    <div className="bg-warning-soft/60 flex flex-col gap-2.5 rounded-lg border p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-foreground font-medium">{approval.previewSummary}</p>
        <span className="text-warning shrink-0 text-xs font-medium">
          {STATUS_LABEL[approval.status]}
        </span>
      </div>

      {confirm.error && (
        <p role="alert" className="text-danger text-xs">
          {(confirm.error as Error).message}
        </p>
      )}

      {isPending && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              confirm.mutate({
                approvalId: approval.id,
                conversationId: approval.conversationId,
              })
            }
          >
            <Check className="mr-1 size-3.5" aria-hidden />
            {confirm.isPending ? 'Working…' : 'Approve'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              reject.mutate({
                approvalId: approval.id,
                conversationId: approval.conversationId,
              })
            }
          >
            <X className="mr-1 size-3.5" aria-hidden />
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
