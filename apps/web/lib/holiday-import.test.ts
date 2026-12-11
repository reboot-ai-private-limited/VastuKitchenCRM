// @vitest-environment node
import { WB_HOLIDAYS, WB_HOLIDAY_YEARS, wbHolidayRows } from '@vastu/contracts';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';
import {
  HOLIDAY_TEMPLATE_CSV,
  importableRows,
  mapHolidayTable,
  parseHolidayDate,
  parseStates,
} from './holiday-import';

describe('parseHolidayDate', () => {
  it('reads YYYY-MM-DD, DD/MM/YYYY (day first) and its other separators', () => {
    expect(parseHolidayDate('2027-01-26')).toBe('2027-01-26');
    expect(parseHolidayDate(' 2027-1-6 ')).toBe('2027-01-06');
    expect(parseHolidayDate('26/01/2027')).toBe('2027-01-26');
    expect(parseHolidayDate('03/04/2027')).toBe('2027-04-03');
    expect(parseHolidayDate('3-4-2027')).toBe('2027-04-03');
    expect(parseHolidayDate('26.01.2027')).toBe('2027-01-26');
  });
  it('reads Excel date cells (a Date at midnight UTC) and Excel serial numbers', () => {
    expect(parseHolidayDate(new Date(Date.UTC(2027, 9, 8)))).toBe('2027-10-08');
    expect(parseHolidayDate(46_387)).toBe('2026-12-31'); // Excel serial for 31 Dec 2026
  });
  it('refuses what is not a real date', () => {
    for (const bad of ['', null, undefined, 'soon', '31/02/2027', '2027-13-01', '1/1/27', 12, new Date('x'), true])
      expect(parseHolidayDate(bad as never)).toBeNull();
  });
});

describe('parseStates', () => {
  it('takes codes or names, any case, and reports what is no state', () => {
    expect(parseStates('wb; West Bengal, KA')).toEqual({ codes: ['WB', 'KA'], unknown: [] });
    expect(parseStates('')).toEqual({ codes: [], unknown: [] });
    expect(parseStates('All')).toEqual({ codes: [], unknown: [] });
    expect(parseStates('WB, Atlantis')).toEqual({ codes: ['WB'], unknown: ['Atlantis'] });
  });
});

describe('mapHolidayTable', () => {
  it('maps the template as written', () => {
    const t = mapHolidayTable(parseCsv(HOLIDAY_TEMPLATE_CSV));
    expect(t.missing).toEqual([]);
    expect(t.rows).toHaveLength(3);
    expect(t.rows.every((r) => r.problems.length === 0)).toBe(true);
    expect(t.rows[2]).toMatchObject({ line: 4, date: '2027-12-24', states: ['WB', 'KA'], });
  });

  it('finds columns by their usual names and says what each bad row needs', () => {
    const t = mapHolidayTable(
      [
        ['Holiday Date', 'Occasion', 'State', 'Extra'],
        ['26/01/2027', 'Republic Day', '', 'x'],
        ['31/02/2027', 'Nope', '', ''],
        ['2027-05-01', '', '', ''],
        ['2027-06-01', 'Somewhere', 'Atlantis', ''],
        ['', '', '', ''],
        ['2027-07-01', 'x'.repeat(81), '', ''],
      ],
      [],
    );
    expect(t.ignored).toEqual(['Extra']);
    expect(t.rows.map((r) => [r.line, r.problems.length])).toEqual([[2, 0], [3, 1], [4, 1], [5, 1], [7, 1]]); // the blank line is skipped
    expect(t.rows[1]!.problems[0]).toContain('not a date');
    expect(t.rows[2]!.problems[0]).toBe('Name is missing');
    expect(t.rows[3]).toMatchObject({ problems: ['Unknown state: Atlantis'] });
    expect(importableRows(t.rows).map((r) => r.line)).toEqual([2]);
  });

  it('flags repeats inside the file and against the list already saved', () => {
    const t = mapHolidayTable(
      [
        ['date', 'name'],
        ['2027-01-26', 'Republic Day'],
        ['2027-03-22', 'Doljatra'],
        ['2027-03-22', 'DOLJATRA'],
        ['2027-03-22', 'Holi'],
      ],
      [{ date: '2027-01-26', name: 'republic day' }],
    );
    expect(t.rows.map((r) => r.problems.length)).toEqual([1, 0, 1, 0]);
    expect(t.rows[0]!.problems[0]).toContain('Already');
  });

  it('reports a missing date or name column', () => {
    expect(mapHolidayTable([['title'], ['x']]).missing).toEqual(['date']);
    expect(mapHolidayTable([['date'], ['2027-01-01']]).missing).toEqual(['name']);
  });
});

describe('an Excel file', () => {
  it('round-trips: text dates and real date cells both reach the same YYYY-MM-DD', async () => {
    const buf = await writeXlsxFile(
      [
        [{ value: 'Date' }, { value: 'Name' }, { value: 'States' }],
        [{ value: '2027-01-26', format: '@' }, { value: 'Republic Day' }, null],
        [{ value: new Date(Date.UTC(2027, 9, 8)), type: Date, format: 'dd/mm/yyyy' }, { value: 'Maha Nabami' }, { value: 'WB' }],
        [{ value: '08/10/2027', format: '@' }, { value: 'Slash text' }, null],
      ],
      {},
    ).toBuffer();
    const sheet = await readSheet(buf);
    const rows = mapHolidayTable(sheet as never).rows;
    expect(rows.map((r) => r.problems)).toEqual([[], [], []]);
    expect(rows.map((r) => r.date)).toEqual(['2027-01-26', '2027-10-08', '2027-10-08']);
    expect(rows[1]).toMatchObject({ name: 'Maha Nabami', states: ['WB'] });
  });
});

describe('the West Bengal list', () => {
  it.each(WB_HOLIDAY_YEARS)('%i has valid, unique, in-year holidays', (year) => {
    const rows = wbHolidayRows(year);
    expect(rows.length).toBeGreaterThan(30);
    const keys = new Set<string>();
    for (const r of rows) {
      expect(r.date.startsWith(`${year}-`)).toBe(true);
      expect(parseHolidayDate(r.date)).toBe(r.date);
      expect(r.name.length).toBeLessThanOrEqual(80);
      keys.add(`${r.date}|${r.name.toLowerCase()}`);
    }
    expect(keys.size).toBe(rows.length);
    expect(rows.length).toBeLessThanOrEqual(100); // one bulk request
    expect(WB_HOLIDAYS[year].filter((h) => h.check).length).toBeGreaterThan(0);
  });
});
