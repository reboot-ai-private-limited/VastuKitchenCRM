import { describe, expect, it } from 'vitest';
import { applyFilters, isFiltered, NO_FILTERS, optionsOf, reportCsv, totalsRow, type Column, type Row } from './hr-report-grid';

const cols: Column[] = [
  { key: 'name', label: 'Employee' },
  { key: 'dept', label: 'Department' },
  { key: 'net', label: 'Net', sum: true },
];
const rows: Row[] = [
  { name: 'Amit Roy', dept: 'Design', net: 28100 },
  { name: 'Sample, Installer', dept: 'Installation', net: 17100 },
  { name: 'Asha', dept: 'Design', net: 1000 },
];

describe('report grid', () => {
  it('filters by a chosen value and by search text in any cell', () => {
    expect(applyFilters(rows, cols, { search: '', equals: { dept: 'Design' } })).toHaveLength(2);
    expect(applyFilters(rows, cols, { search: 'install', equals: {} })).toHaveLength(1);
    expect(applyFilters(rows, cols, NO_FILTERS)).toHaveLength(3);
  });
  it('knows when anything is filtering', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(isFiltered({ search: ' ', equals: { dept: '' } })).toBe(false);
    expect(isFiltered({ search: 'x', equals: {} })).toBe(true);
  });
  it('adds up only the sum columns', () => {
    expect(totalsRow(rows, cols)).toEqual({ name: 'Total', dept: '', net: 46200 });
    expect(totalsRow(rows, [cols[0]!])).toBeNull();
  });
  it('exports only the rows given, quoted where needed, with the totals row', () => {
    const csv = reportCsv(applyFilters(rows, cols, { search: '', equals: { dept: 'Installation' } }), cols);
    expect(csv).toBe('Employee,Department,Net\r\n"Sample, Installer",Installation,17100\r\nTotal,,17100');
  });
  it('lists dropdown options once, sorted', () => {
    expect(optionsOf(rows, 'dept')).toEqual(['Design', 'Installation']);
  });
});
