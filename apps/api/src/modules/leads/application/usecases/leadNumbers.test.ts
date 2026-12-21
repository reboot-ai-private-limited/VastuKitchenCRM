import { describe, expect, it } from 'vitest';
import { addedNumbers } from '../services/leadNumbers.js';

const lead = { phone: '9830000001', altPhone: null, otherPhones: [] };
const other = (phone: string) => ({ label: 'Site', phone });

describe('numbers on a lead', () => {
  it('reports only the numbers being added', () => {
    expect(addedNumbers(lead, { ...lead, otherPhones: [other('9830000002')] })).toEqual([
      '9830000002',
    ]);
  });

  it('refuses the same number twice on one lead', () => {
    expect(() => addedNumbers(lead, { ...lead, altPhone: lead.phone })).toThrow('more than once');
  });

  it('lets an old repeat stay, so other edits are not blocked', () => {
    const old = { ...lead, altPhone: lead.phone };
    expect(addedNumbers(old, old)).toEqual([]);
  });
});
