import { describe, expect, it } from 'vitest';
import { fillLetter, LETTERS } from './hr-letters';

describe('letters', () => {
  it('fills placeholders and leaves a blank for missing values', () => {
    expect(fillLetter('Dear {{name}}, from {{joining}}', { name: 'Asha', joining: null })).toBe('Dear Asha, from ________');
  });
  it('every template only uses known placeholders', () => {
    const known = ['name', 'designation', 'company', 'joining', 'code', 'manager', 'confirmed', 'lastDay'];
    for (const l of LETTERS) for (const m of l.body.matchAll(/\{\{(\w+)\}\}/g)) expect(known).toContain(m[1]);
  });
});
