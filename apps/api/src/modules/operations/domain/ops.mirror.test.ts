import { DEFAULT_TODO_MASTER } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { OpsRecord } from './ops.entity.js';
import { mirrorTodos } from './ops.mirror.js';
import { newStages, stageOf } from './ops.rules.js';

const NOW = new Date('2026-11-10T10:00:00Z');
const record = (): OpsRecord => ({
  id: 'o1',
  projectId: 'p1',
  stages: newStages(NOW),
  requirements: [],
  payments: [],
  startedAt: NOW,
  startedById: 'admin1',
  fromTodos: true,
});
const todos = (...done: string[]) =>
  DEFAULT_TODO_MASTER.items.map((i) => ({
    key: i.key,
    done: done.includes(i.key),
    dueOn: i.key === 'CUT_LIST' ? '2026-11-12' : null,
  }));

describe('mirroring to-dos into Production', () => {
  it('follows the ticks, and takes the open due date as the forecast', () => {
    const r = record();
    mirrorTodos(r, todos('FINAL_BOQ'), NOW);
    expect(stageOf(r, 'FINAL_ESTIMATE').status).toBe('DONE');
    expect(stageOf(r, 'PRODUCTION_LISTS')).toMatchObject({
      status: 'ACTIVE',
      forecastOn: '2026-11-12',
    });
    expect(stageOf(r, 'PAYMENT').status).toBe('LOCKED');
    mirrorTodos(r, todos(), NOW);
    expect(stageOf(r, 'FINAL_ESTIMATE').status).toBe('ACTIVE');
  });

  it('never assumes payment or handover when their to-do is missing', () => {
    const r = record();
    mirrorTodos(r, [], NOW);
    expect(stageOf(r, 'PAYMENT').status).not.toBe('DONE');
    expect(stageOf(r, 'HANDOVER').status).not.toBe('DONE');
    expect(stageOf(r, 'MATERIAL').status).toBe('DONE');
  });
});
