import { describe, expect, it } from 'vitest';
import { groupOpen } from './nav-collapse';

describe('nav collapse state', () => {
  it('every group is open unless folded', () => {
    expect(groupOpen('HR', new Set())).toBe(true);
    expect(groupOpen('HR', new Set(['HR']))).toBe(false);
    expect(groupOpen('Sales', new Set(['HR']))).toBe(true);
  });
});
