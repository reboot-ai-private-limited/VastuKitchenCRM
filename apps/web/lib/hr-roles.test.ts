import { describe, expect, it } from 'vitest';
import { rolesOverview } from './hr-roles';

describe('rolesOverview', () => {
  it('adds up the people and lists the designations that use each role', () => {
    const d = [
      { name: 'Telecaller', role: 'SALES', people: 2, active: true },
      { name: 'Field Sales', role: 'SALES', people: 1, active: true },
      { name: 'Old', role: 'SALES', people: 0, active: false },
      { name: 'Blank', role: null, people: 3, active: true },
    ];
    expect(rolesOverview(['SALES', 'OFFICE'], d)).toEqual([
      { role: 'SALES', people: 3, designations: ['Telecaller', 'Field Sales'] },
      { role: 'OFFICE', people: 0, designations: [] },
    ]);
  });
});
