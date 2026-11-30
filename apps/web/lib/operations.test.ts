import { describe, expect, it } from 'vitest';
import { mediaKindOf, needsReason } from './operations';

describe('operations helpers', () => {
  it('asks for a reason only when a set date moves', () => {
    expect(needsReason(null, '2026-12-05')).toBe(false);
    expect(needsReason('2026-12-05', '2026-12-05')).toBe(false);
    expect(needsReason('2026-12-05', '2026-12-08')).toBe(true);
  });
  it('maps picked files to media kinds', () => {
    const f = (type: string) => new File(['x'], 'x', { type });
    expect(mediaKindOf(f('image/jpeg'))).toBe('IMAGE');
    expect(mediaKindOf(f('video/mp4'))).toBe('VIDEO');
    expect(mediaKindOf(f('audio/webm'))).toBe('AUDIO');
    expect(mediaKindOf(f('application/pdf'))).toBe('FILE');
  });
});

describe('next step', () => {
  const st = (key: string, status: string, over: object = {}) =>
    ({
      key,
      status,
      canAct: false,
      forecastOn: '2026-12-05',
      doneAt: null,
      owner: null,
      items: [],
      ...over,
    }) as never;
  it('tells the person whose turn it is exactly what to do', async () => {
    const { nextStep } = await import('./operations');
    const r = nextStep([
      st('PRODUCTION_LISTS', 'DONE'),
      st('FACTORY', 'ACTIVE', {
        canAct: true,
        items: [
          { key: 'PASTING', done: true },
          { key: 'CUTTING', done: false },
        ],
      }),
    ]);
    expect(r).toMatchObject({ kind: 'yours', todo: 'Tick Cutting next' });
  });
  it('asks to plan a date first when there is none', async () => {
    const { nextStep } = await import('./operations');
    expect(nextStep([st('MATERIAL', 'ACTIVE', { canAct: true, forecastOn: null })])).toMatchObject({
      todo: 'Plan a date, then mark material ready',
    });
  });
  it('otherwise says what the job waits on, or that it is done', async () => {
    const { nextStep } = await import('./operations');
    expect(nextStep([st('MATERIAL', 'ACTIVE')]).kind).toBe('waiting');
    expect(nextStep([st('HANDOVER', 'DONE')]).kind).toBe('done');
  });
  it('compares finish to plan in plain words', async () => {
    const { punctuality } = await import('./operations');
    expect(punctuality('2026-12-05', '2026-12-07T10:00:00Z')).toBe('2 days late');
    expect(punctuality('2026-12-05', '2026-12-05T18:00:00Z')).toBe('on time');
    expect(punctuality('2026-12-05', '2026-12-04T10:00:00Z')).toBe('1 day early');
  });
});
