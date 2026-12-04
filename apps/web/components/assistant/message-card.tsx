'use client';

import type { AssistantCitationDto, AssistantMessageDto, AssistantRefKind } from '@vastu/contracts';
import { AlertCircle, ArrowUpRight, Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import Link from 'next/link';
import { useSubmitAssistantFeedback } from '@/lib/api/assistant';
import { citationHref } from '@/lib/assistant-stream';
import { cn } from '@/lib/utils';
import { AgentFormMessagePill } from './agent-form-card';
import { ApprovalCard } from './approval-card';
import { AssistantAnswer } from './assistant-answer';

const KIND_LABEL: Record<AssistantRefKind, string> = {
  LEAD: 'Lead',
  CUSTOMER: 'Customer',
  PROPOSAL: 'Proposal',
  PROJECT: 'Project',
  OPS: 'Production',
  POST: 'Post',
  DOC: 'Document',
  TODO: 'To-do',
  COMPLAINT: 'Complaint',
  WHATSAPP: 'WhatsApp',
  STOCK: 'Stock',
  EMPLOYEE: 'Employee',
};

function ReferenceLink({ citation }: { citation: AssistantCitationDto }) {
  return (
    <Link
      href={citationHref(citation)}
      className="bg-secondary hover:bg-primary-soft text-foreground inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
    >
      <span className="text-muted-foreground">{KIND_LABEL[citation.kind]} ·</span>
      <span className="max-w-48 truncate">{citation.label}</span>
      <ArrowUpRight className="text-muted-foreground size-3 shrink-0" aria-hidden />
    </Link>
  );
}

export function MessageCard({
  message,
  onOpenForm,
}: {
  message: AssistantMessageDto;
  onOpenForm?: (formId: string) => void;
}) {
  const feedback = useSubmitAssistantFeedback();

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="bg-primary-soft text-foreground max-w-[78%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap">
          {message.content}
        </p>
      </div>
    );
  }

  const currentRating = message.feedback?.rating ?? null;

  return (
    <article className="max-w-[65ch] space-y-3 py-1 text-sm">
      <AssistantAnswer content={message.content} />

      {message.actionsTaken.length > 0 && (
        <ul className="space-y-1 border-t pt-2.5 text-xs">
          {message.actionsTaken.map((a) => (
            <li key={a.callId} className="text-foreground flex items-start gap-2">
              <Check className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{a.summary}</span>
            </li>
          ))}
        </ul>
      )}

      {message.partialFailures.length > 0 && (
        <ul className="space-y-1 border-t pt-2.5 text-xs">
          {message.partialFailures.map((f) => (
            <li key={f.callId} className="text-danger flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {f.summary}
                {f.errorMessage && f.errorMessage !== f.summary ? ` — ${f.errorMessage}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      {message.pendingApprovals.length > 0 && (
        <div className="space-y-2 pt-1">
          {message.pendingApprovals.map((pa) => (
            <ApprovalCard key={pa.id} approval={pa} />
          ))}
        </div>
      )}

      {message.formRequests && message.formRequests.length > 0 && (
        <div className="space-y-2 pt-1">
          {message.formRequests.map((form) => (
            <AgentFormMessagePill key={form.id} form={form} onOpen={onOpenForm} />
          ))}
        </div>
      )}

      {message.citations.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {message.citations.map((c, idx) => (
            <ReferenceLink key={`${c.kind}:${c.id}:${idx}`} citation={c} />
          ))}
        </div>
      )}

      <div className="flex items-center gap-1 pt-0.5">
        <button
          type="button"
          aria-label="Helpful answer"
          disabled={feedback.isPending}
          onClick={() =>
            feedback.mutate({
              messageId: message.id,
              conversationId: message.conversationId,
              rating: 'up',
            })
          }
          className={cn(
            'rounded p-1.5 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            currentRating === 'up' ? 'text-success' : 'text-muted-foreground',
          )}
        >
          <ThumbsUp className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Not helpful"
          disabled={feedback.isPending}
          onClick={() =>
            feedback.mutate({
              messageId: message.id,
              conversationId: message.conversationId,
              rating: 'down',
            })
          }
          className={cn(
            'rounded p-1.5 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            currentRating === 'down' ? 'text-danger' : 'text-muted-foreground',
          )}
        >
          <ThumbsDown className="size-3.5" />
        </button>
      </div>
    </article>
  );
}
