'use client';

import type { RoleName, TodoDto } from '@vastu/contracts';
import { Check, IndianRupee, Lock, MessageCircle, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDate, formatINR } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';
import { AssigneeStack, DueBadge, SystemLine } from './todo-bits';

/** One to-do as a card, with the one thing to do next as its button. */
export function TodoCard({
  todo: t,
  onOpen,
  onToggle,
}: {
  todo: TodoDto;
  onOpen: () => void;
  onToggle: (done: boolean) => void;
}) {
  const s = t.system;
  // File and payment to-dos finish by themselves: their button opens the place to do that.
  const action =
    t.completed || s?.locked
      ? null
      : s?.paymentPercent != null
        ? { label: 'Record payment', icon: IndianRupee, run: onOpen }
        : s?.needsFile && t.files.length === 0
          ? { label: 'Upload file', icon: Paperclip, run: onOpen }
          : { label: 'Mark done', icon: Check, run: () => onToggle(true) };

  return (
    <li
      className={cn(
        'bg-card shadow-card hover:border-primary flex flex-col gap-2 rounded-xl border p-3 transition',
        s?.highImpact && !t.completed && 'border-l-danger border-l-4',
        s?.locked && 'bg-muted/40 shadow-none',
      )}
    >
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span
          className={cn(
            'flex items-start gap-1.5 text-sm font-semibold',
            t.completed && 'text-muted-foreground line-through',
          )}
        >
          {s?.locked && <Lock className="mt-0.5 size-3.5 shrink-0" aria-label="Waiting" />}
          {t.title}
        </span>
        {s && <SystemLine t={t} />}
        {t.siteRequirement && (
          <span className="text-warning mt-0.5 block text-xs font-medium">
            Extra requirement
            {t.extraTeam && ` · ${ROLE_LABEL[t.extraTeam as RoleName] ?? t.extraTeam}`}
            {t.charge != null && ` · ${formatINR(t.charge)}`}
          </span>
        )}
        <span className="text-muted-foreground mt-0.5 block text-xs">
          Added {formatDate(t.createdAt)}
          {t.files.length > 0 && ` · ${t.files.length} file${t.files.length > 1 ? 's' : ''}`}
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <DueBadge todo={t} />
        <AssigneeStack people={t.assignees} />
        {t.commentCount > 0 && (
          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
            <MessageCircle className="size-3.5" aria-hidden />
            {t.commentCount}
          </span>
        )}
        {action && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={action.run}>
            <action.icon /> {action.label}
          </Button>
        )}
        {t.completed && (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground ml-auto"
            onClick={() => onToggle(false)}
          >
            Reopen
          </Button>
        )}
      </div>
    </li>
  );
}
