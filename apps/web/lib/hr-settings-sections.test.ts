import { describe, expect, it } from 'vitest';
import { SETTINGS_ITEMS } from './hr-settings';

describe('statutory tabs', () => {
  const tabs = SETTINGS_ITEMS.filter((i) => i.policy === 'statutory.in');

  it('each tab edits its own blocks, with the form shown straight away', () => {
    expect(tabs.length).toBe(3);
    for (const t of tabs) {
      expect(t.inline).toBe(true);
      expect(t.sections?.length).toBeGreaterThan(0);
    }
  });

  it('together the tabs cover every block exactly once (no duplicated forms)', () => {
    const all = tabs.flatMap((t) => t.sections ?? []).sort();
    expect(all).toEqual(
      ['Code on Wages', 'EPF', 'ESI', 'Gratuity', 'Labour Welfare Fund', 'Professional tax'].sort(),
    );
  });
});
