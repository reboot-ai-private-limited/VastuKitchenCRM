import { describe, expect, it } from 'vitest';
import { fillLetter, unknownPlaceholders } from './hr-letters';

describe('letters', () => {
  it('fills placeholders and leaves a blank for missing values', () => {
    expect(fillLetter('Dear {{employee_name}}, from {{joining_date}}', { employee_name: 'Asha', joining_date: null })).toBe('Dear Asha, from ________');
  });
  it('fills an older template that still says designation', () => {
    expect(fillLetter('As {{designation}}, then {{new_designation}}', { role: 'Designer', new_role: 'Lead' })).toBe('As Designer, then Lead');
  });
  it('spots words that are not placeholders', () => {
    expect(unknownPlaceholders('Dear {{employee_name}} {{employe_code}} {{employe_code}}')).toEqual(['employe_code']);
    expect(unknownPlaceholders('Dear {{employee_name}} at {{company}}')).toEqual([]);
  });
});
