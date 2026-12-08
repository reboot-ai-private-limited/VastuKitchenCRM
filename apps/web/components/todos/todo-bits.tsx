'use client';

import type { RoleName, TodoDto } from '@vastu/contracts';
import { ROLE_LABEL } from '@/lib/hr';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { initials } from '@/lib/format';
import { dueChip } from '@/lib/todos';
import { cn } from '@/lib/utils';

const TONE = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
  neutral: 'bg-neutral-soft text-neutral',
} as const;

export function DueBadge({ todo }: { todo: Pick<TodoDto, 'dueOn' | 'completed' | 'isOverdue'> }) {
  const chip = dueChip(todo);
  if (!chip) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE[chip.tone],
      )}
    >
      {chip.label}
    </span>
  );
}

/** Up to three avatars, then "+N". The names are in the accessible label. */
export function AssigneeStack({ people }: { people: Array<{ id: string; name: string }> }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, 3);
  return (
    <span
      className="flex -space-x-1.5"
      role="img"
      aria-label={`Assigned to ${people.map((p) => p.name).join(', ')}`}
    >
      {shown.map((p) => (
        <Avatar key={p.id} className="ring-card size-6 ring-2">
          <AvatarFallback className="text-[0.5625rem]">{initials(p.name)}</AvatarFallback>
        </Avatar>
      ))}
      {people.length > shown.length && (
        <span className="bg-muted text-muted-foreground ring-card grid size-6 place-items-center rounded-full text-[0.5625rem] font-medium ring-2">
          +{people.length - shown.length}
        </span>
      )}
    </span>
  );
}

/** What a locked to-do says under its title: team, flags and why it is waiting. */
export function SystemLine({ t, brief }: { t: TodoDto; brief?: boolean }) {
  const s = t.system;
  if (!s) return null;
  const parts: Array<{ text: string; tone?: string }> = [
    { text: ROLE_LABEL[s.team as RoleName] ?? s.team },
  ];
  if (s.highImpact) parts.push({ text: 'High impact', tone: 'text-danger font-medium' });
  if (s.skippedReason) parts.push({ text: 'Not needed' });
  if (s.locked) {
    // A card says just enough; the to-do itself says the rest.
    const names = brief ? s.waitingFor.slice(0, 2) : s.waitingFor;
    const more = s.waitingFor.length - names.length;
    parts.push({ text: `Waits for ${names.join(', ')}${more > 0 ? ` +${more}` : ''}` });
    if (!brief)
      parts.push({
        text: `Goes to ${ROLE_LABEL[s.team as RoleName] ?? s.team} team when it opens`,
      });
  } else if (!t.completed && t.assignees.length === 0)
    parts.push({ text: 'Nobody assigned', tone: 'text-warning' });
  if (s.needsFile && !t.completed && t.files.length === 0 && !(brief && s.locked))
    parts.push({ text: 'Needs file' });
  if (s.checkAgain) parts.push({ text: 'Check again', tone: 'text-warning font-medium' });
  if (s.dateAtRisk) parts.push({ text: 'Date at risk', tone: 'text-warning font-medium' });
  return (
    <span className="text-muted-foreground block text-xs no-underline">
      {parts.map((p, i) => (
        <span key={p.text} className={p.tone}>
          {i > 0 && ' · '}
          {p.text}
        </span>
      ))}
    </span>
  );
}
