import { describe, expect, it } from 'vitest';
import { majorityRole } from './designation.rules.js';

describe('majorityRole', () => {
  it('takes the role most people hold', () => {
    expect(majorityRole(['SALES', 'SALES', 'OFFICE'])).toBe('SALES');
    expect(majorityRole(['DESIGNER'])).toBe('DESIGNER');
  });
  it('leaves a tie, or an empty designation, for a person to decide', () => {
    expect(majorityRole(['SALES', 'OFFICE'])).toBeNull();
    expect(majorityRole([])).toBeNull();
  });
});
