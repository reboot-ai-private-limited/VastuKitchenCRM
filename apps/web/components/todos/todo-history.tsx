'use client';

import type { ProjectActivityDto, TodoCommentDto } from '@vastu/contracts';
import { ActivityFiles } from '@/components/projects/activity-files';
import { dayLabel } from '@/components/projects/feed-rows';
import { useTodoComments, useTodoHistory } from '@/lib/api/todos';
import { formatTime } from '@/lib/format';
import { describeTodoLine } from '@/lib/project-activity';

export { dayLabel };

export type StreamItem =
  | { kind: 'comment'; at: string; comment: TodoCommentDto }
  | { kind: 'line'; at: string; line: ProjectActivityDto }
  | { kind: 'day'; at: string; label: string };

/**
 * Comments and the to-do's history in one stream, oldest first, with a "Today" / "Yesterday" /
 * "5 Dec" marker wherever the day changes, like a chat.
 */
export function mergeStream(
  comments: TodoCommentDto[],
  history: ProjectActivityDto[],
  now: Date = new Date(),
): StreamItem[] {
  const items: Array<Exclude<StreamItem, { kind: 'day' }>> = [
    ...comments.map((c) => ({ kind: 'comment' as const, at: c.createdAt, comment: c })),
    ...history.map((l) => ({ kind: 'line' as const, at: l.at, line: l })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: StreamItem[] = [];
  let last: string | null = null;
  for (const it of items) {
    const label = dayLabel(it.at, now);
    if (label !== last) {
      out.push({ kind: 'day', at: it.at, label });
      last = label;
    }
    out.push(it);
  }
  return out;
}

/** Both queries, merged. Pending until the comments arrive; the history may follow a moment later. */
export function useTodoStream(todoId: string) {
  const comments = useTodoComments(todoId);
  const history = useTodoHistory(todoId);
  return {
    comments,
    history,
    items: comments.data ? mergeStream(comments.data, history.data ?? []) : [],
  };
}

/** One grey history line: "Asha changed the due date: 14 Dec → 18 Dec (material late) · 3:40 PM". */
export function TodoHistoryLine({ line }: { line: ProjectActivityDto }) {
  const d = describeTodoLine(line);
  const reason = typeof line.data['reason'] === 'string' ? line.data['reason'] : null;
  return (
    <li className="text-muted-foreground py-2 text-sm sm:pl-[4.75rem]">
      <span
        aria-hidden
        className="bg-muted-foreground/40 mr-2 inline-block size-1.5 rounded-full align-middle"
      />
      <span className="text-foreground font-medium">{d.who}</span> {d.what}
      {reason && <> ({reason})</>}
      <time dateTime={line.at} className="ml-1.5 text-xs">
        · {formatTime(line.at)}
      </time>
      {line.files && line.files.length > 0 && <ActivityFiles files={line.files} />}
    </li>
  );
}

/** "Today", centred between thin rules. */
export function DayMarker({ label }: { label: string }) {
  return (
    <li className="text-muted-foreground flex items-center gap-3 py-2 text-xs font-medium">
      <span className="bg-border h-px flex-1" aria-hidden />
      {label}
      <span className="bg-border h-px flex-1" aria-hidden />
    </li>
  );
}
