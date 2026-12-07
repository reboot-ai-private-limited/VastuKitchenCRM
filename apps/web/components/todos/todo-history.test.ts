import type { ProjectActivityDto, TodoCommentDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { mergeStream } from './todo-history';

const comment = (id: string, at: string): TodoCommentDto => ({
  id,
  todoId: 't1',
  author: { id: 'u1', name: 'Asha' },
  text: 'hi',
  images: [],
  createdAt: at,
  canDelete: false,
});
const line = (id: string, at: string): ProjectActivityDto => ({
  id,
  type: 'TODO_DUE_CHANGED',
  at,
  actor: null,
  data: {},
});

describe('the to-do stream', () => {
  it('merges comments and history by time, with a marker where the day changes', () => {
    const now = new Date('2026-12-07T12:00:00');
    const items = mergeStream(
      [comment('c1', '2026-12-06T09:00:00'), comment('c2', '2026-12-07T09:30:00')],
      [line('l1', '2026-12-07T09:00:00'), line('l0', '2026-12-05T10:00:00')],
      now,
    );
    expect(
      items.map((i) => (i.kind === 'day' ? i.label : i.kind === 'line' ? i.line.id : i.comment.id)),
    ).toEqual([expect.stringMatching(/5 Dec/), 'l0', 'Yesterday', 'c1', 'Today', 'l1', 'c2']);
  });
});
