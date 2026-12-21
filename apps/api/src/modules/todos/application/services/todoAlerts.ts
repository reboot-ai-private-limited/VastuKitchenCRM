import type { Alert, AlertSenderPort, ProjectsGatewayPort } from '../../domain/ports.js';
import type { Todo, TodoComment } from '../../domain/todo.entity.js';

const preview = (text: string): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 90 ? `${t.slice(0, 87)}...` : t;
};
const without = (ids: Iterable<string>, ...excluded: Array<string | null | undefined>): string[] =>
  [...new Set(ids)].filter((id) => !excluded.includes(id));

/**
 * Who hears about what. Only the people involved: assignees, the creator, the people the creator
 * asked to be told on completion, and earlier commenters — never the person who did it, and (unlike
 * the project feed) NOT every Admin, to keep the owner's phone quiet.
 */
export class TodoAlerts {
  constructor(
    private readonly sender: AlertSenderPort,
    /** People on the project who join only after payment clearance: their alerts wait. */
    private readonly waiting: (projectId: string) => Promise<string[]> = async () => [],
  ) {}

  /** Nobody to tell (e.g. only the author was involved): do nothing rather than send an empty alert. */
  private async deliver(userIds: string[], alert: Alert): Promise<void> {
    if (userIds.length === 0) return;
    const held =
      alert.ref.kind === 'TODO' && alert.ref.projectId
        ? await this.waiting(alert.ref.projectId)
        : [];
    const to = userIds.filter((id) => !held.includes(id));
    if (to.length > 0) await this.sender.send(to, alert);
  }

  /** Someone who waited for payment clearance has joined: what is already theirs to do. */
  joined(userId: string, todos: Todo[], projectName: string): Promise<void> {
    const first = todos[0]!;
    return this.sender.send([userId], {
      type: 'TODO_ASSIGNED',
      title:
        todos.length === 1
          ? `Assigned to you: ${first.title}`
          : `You have ${todos.length} to-dos on ${projectName}`,
      body:
        todos.length === 1
          ? `${projectName} · payment cleared, you are on the project now`
          : todos
              .slice(0, 3)
              .map((t) => t.title)
              .join(', ') + (todos.length > 3 ? '…' : ''),
      ref: { kind: 'TODO', id: first.id, projectId: first.projectId },
    });
  }

  private ref(todo: Todo) {
    return { kind: 'TODO' as const, id: todo.id, projectId: todo.projectId };
  }

  assigned(
    todo: Todo,
    userIds: string[],
    actorName: string,
    projectName: string,
    actorId: string,
  ): Promise<void> {
    return this.deliver(without(userIds, actorId), {
      type: 'TODO_ASSIGNED',
      title: `Assigned to you: ${todo.title}`,
      body: `${actorName} · ${projectName}${todo.dueOn ? ` · due ${todo.dueOn}` : ''}`,
      ref: this.ref(todo),
    });
  }

  /** A to-do went to a lead whose account is off: the Admins have to hand it on. */
  leadInactive(todo: Todo, adminIds: string[], lead: string, projectName: string): Promise<void> {
    return this.deliver(without(adminIds), {
      type: 'TODO_ASSIGNED',
      title: `Reassign: ${todo.title}`,
      body: `${projectName} · ${lead}'s account is off`,
      ref: this.ref(todo),
    });
  }

  /** A locked to-do opened: it is someone's turn. */
  opened(todo: Todo, userIds: string[], projectName: string): Promise<void> {
    return this.deliver(without(userIds), {
      type: 'TODO_ASSIGNED',
      title: `Ready to start: ${todo.title}`,
      body: `${todo.system?.highImpact ? 'High impact · ' : ''}${projectName}${todo.dueOn ? ` · due ${todo.dueOn}` : ''}`,
      ref: this.ref(todo),
    });
  }

  /** Another to-do now ends too late for this one's date, which stays as it is. */
  dateAtRisk(
    todo: Todo,
    causeTitle: string,
    userIds: string[],
    projectName: string,
  ): Promise<void> {
    return this.deliver(without(userIds), {
      type: 'TODO_DUE_CHANGED',
      title: `Date at risk: ${todo.title}`,
      body: `"${causeTitle}" moved · ${projectName} · still due ${todo.dueOn}`,
      ref: this.ref(todo),
    });
  }

  dueChanged(todo: Todo, actorName: string, actorId: string, projectName: string): Promise<void> {
    return this.deliver(without(todo.assigneeIds, actorId), {
      type: 'TODO_DUE_CHANGED',
      title: `Due date changed: ${todo.title}`,
      body: `${actorName} · ${projectName} · ${todo.dueOn ? `now due ${todo.dueOn}` : 'due date removed'}`,
      ref: this.ref(todo),
    });
  }

  /** Another measurement became the final one after the design may have been started from the old one. */
  finalChanged(todo: Todo, userIds: string[], actorId: string, projectName: string): Promise<void> {
    return this.deliver(without(userIds, actorId), {
      type: 'TODO_COMMENT',
      title: 'Final measurement changed',
      body: `${projectName} · check the design against the new measurement`,
      ref: this.ref(todo),
    });
  }

  /** The creator and everyone they asked to be told, except whoever completed it. */
  completed(todo: Todo, actorName: string, actorId: string, projectName: string): Promise<void> {
    return this.deliver(without([todo.createdById, ...todo.notifyOnDoneIds], actorId), {
      type: 'TODO_COMPLETED',
      title: 'To-do completed',
      body: `${actorName} completed "${todo.title}" in ${projectName}`,
      ref: this.ref(todo),
    });
  }

  commented(
    todo: Todo,
    comment: TodoComment,
    earlierCommenterIds: string[],
    authorName: string,
  ): Promise<void> {
    return this.deliver(
      without([...todo.assigneeIds, todo.createdById, ...earlierCommenterIds], comment.authorId),
      {
        type: 'TODO_COMMENT',
        title: `New comment on "${todo.title}"`,
        body: `${authorName}: ${comment.text ? preview(comment.text) : comment.images.length === 1 ? 'sent a photo' : `sent ${comment.images.length} photos`}`,
        ref: this.ref(todo),
      },
    );
  }
}

/** Kept for symmetry with other modules: resolves a project's display name for alert text. */
export async function projectNameOf(
  projects: ProjectsGatewayPort,
  projectId: string,
): Promise<string> {
  return (await projects.names([projectId]))[0]?.name ?? 'the project';
}
