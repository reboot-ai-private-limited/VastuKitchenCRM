import { describe, expect, it } from 'vitest';
import { formatEntry, formatPacks, toStock, unitChoices } from './units.js';

const m = { id: 'm', name: 'Metre', shortName: 'm', family: 'LENGTH' as const, factor: 1000 };
const ft = { id: 'ft', name: 'Foot', shortName: 'ft', family: 'LENGTH' as const, factor: 304.8 };
const kg = { id: 'kg', name: 'Kilogram', shortName: 'kg', family: 'WEIGHT' as const, factor: 1000 };

describe('unit choices', () => {
  it('offers the family and the packs, never another family', () => {
    expect(unitChoices(m, [m, ft, kg], [{ name: 'Roll', size: 50 }])).toEqual([
      { name: 'ft', size: 0.3048 },
      { name: 'Roll', size: 50 },
    ]);
    expect(toStock(10, 0.3048)).toBe(3.048);
    expect(formatEntry(3.048, { name: 'ft', size: 0.3048 }, 'm')).toBe('10 ft (3.048 m)');
  });

  it('counts whole packs', () => {
    expect(formatPacks(1000, [{ name: 'Box', size: 400 }])).toBe('2 × Box + 200');
    expect(formatPacks(100, [{ name: 'Box', size: 400 }])).toBeNull();
  });
});
