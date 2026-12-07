import type { ProjectActivityDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { activityDetail, describeTodoLine } from './project-activity';

const line = (
  type: ProjectActivityDto['type'],
  data: Record<string, unknown>,
  extra: Partial<ProjectActivityDto> = {},
): ProjectActivityDto => ({
  id: 'a1',
  type,
  at: '2026-12-07T10:00:00.000Z',
  actor: { id: 'u1', name: 'Asha' },
  data,
  ...extra,
});

describe('to-do history lines', () => {
  it('say who was assigned and removed', () => {
    expect(
      activityDetail(
        line('TODO_ASSIGNED', { addedNames: ['Rakesh', 'Tanu'], removedNames: ['Dev'] }),
      ),
    ).toBe('added Rakesh and Tanu; removed Dev');
  });

  it('show a moved date from → to, and a removed one', () => {
    expect(
      describeTodoLine(line('TODO_DUE_CHANGED', { from: '2026-12-14', to: '2026-12-18' })).what,
    ).toMatch(/changed the due date: 14 Dec.* → 18 Dec/);
    expect(activityDetail(line('TODO_DUE_CHANGED', { from: '2026-12-14', to: null }))).toMatch(
      /removed the date/,
    );
  });

  it('count files, and name the automatic ticks', () => {
    expect(describeTodoLine(line('TODO_FILES_ADDED', { count: 3 })).what).toBe('added 3 files');
    expect(describeTodoLine(line('TODO_COMPLETED', { auto: 'DESIGN' }, { actor: null }))).toEqual({
      who: 'Design approval',
      what: 'ticked it',
    });
  });
});
