import { describe, expect, it } from 'vitest';
import { DEFAULT_TODO_MASTER, todoMasterSchema, withDispatchFlag } from '@vastu/contracts';
import { isDispatchStep } from './plan.rules.js';

const step = (key: string, dispatch?: boolean) => ({ system: { key, dispatch } });

describe('the Dispatch step', () => {
  it('is the flagged to-do, whatever it is called', () => {
    const all = [step('PACKING'), step('CUSTOM_1', true), step('DISPATCH')];
    expect(all.map((t) => isDispatchStep(t, all))).toEqual([false, true, false]);
  });

  it('falls back to the built-in step on a project that has none flagged', () => {
    const all = [step('PACKING'), step('DISPATCH')];
    expect(all.map((t) => isDispatchStep(t, all))).toEqual([false, true]);
  });

  it('is nothing when there is no such step', () => {
    const all = [step('PACKING')];
    expect(isDispatchStep(all[0]!, all)).toBe(false);
    expect(isDispatchStep({ system: null }, all)).toBe(false);
  });

  it('allows only one flagged to-do per list', () => {
    const flag = (keys: string[]) => ({
      ...DEFAULT_TODO_MASTER,
      items: DEFAULT_TODO_MASTER.items.map((x) => ({ ...x, dispatch: keys.includes(x.key) ? true : undefined })),
    });
    expect(todoMasterSchema.safeParse(DEFAULT_TODO_MASTER).success).toBe(true);
    expect(DEFAULT_TODO_MASTER.items.filter((x) => x.dispatch).map((x) => x.key)).toEqual(['DISPATCH']);
    expect(todoMasterSchema.safeParse(flag(['PACKING'])).success).toBe(true);
    expect(todoMasterSchema.safeParse(flag(['PACKING', 'DISPATCH'])).success).toBe(false);
  });

  it('flags the built-in Dispatch on a list saved before the flag existed', () => {
    const old = {
      ...DEFAULT_TODO_MASTER,
      items: DEFAULT_TODO_MASTER.items.map((x) => ({ ...x, dispatch: undefined })),
    };
    expect(withDispatchFlag(old).items.filter((x) => x.dispatch).map((x) => x.key)).toEqual(['DISPATCH']);
    const own = { ...old, items: old.items.map((x) => (x.key === 'PACKING' ? { ...x, dispatch: true } : x)) };
    expect(withDispatchFlag(own)).toBe(own);
  });
});
