import { describe, expect, it } from 'vitest';
import { MAX_LINE, reportText, reportVariables, type ReportInput } from './report.js';

const person = (userId: string, role: string, over: Partial<ReportInput['people'][number]> = {}) => ({
  userId,
  role,
  active: true,
  onAttendance: true,
  ...over,
});

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  date: '2026-12-24',
  people: [person('s1', 'SALES'), person('s2', 'SALES'), person('m1', 'MEASUREMENT')],
  present: new Set(['s1', 'm1']),
  work: new Map([
    ['s1', { calls: 20, brochuresSent: 3, proposalsSent: 1, won: 1 }],
    ['m1', { visits: 5, tasksDone: 4 }],
  ]),
  newLeads: 10,
  overdueTasks: 7,
  overdueCapped: false,
  openComplaints: 1,
  ...over,
});

describe('reportVariables', () => {
  it('writes one line per team', () => {
    expect(reportVariables(input())).toEqual([
      'Thu, 24 Dec',
      '2 of 3',
      '1/2 in · 20 calls · 10 new leads · 3 brochures · 1 proposal · 1 won',
      '1/1 in · 5 visits · 4 tasks done',
      'no staff',
      'no staff',
      'no staff',
      'no staff',
      'no staff',
      '7 overdue tasks · 1 open complaint',
    ]);
  });

  it('shows zeros for a team that did nothing', () => {
    const lines = reportVariables(input({ work: new Map(), newLeads: 0 }));
    expect(lines[2]).toBe('1/2 in · 0 calls · 0 new leads · 0 brochures · 0 proposals · 0 won');
  });

  it('adds up the roles that share a line and leaves Admin out', () => {
    const lines = reportVariables(
      input({
        people: [person('p', 'PRODUCTION'), person('f', 'FACTORY'), person('a', 'ADMIN')],
        present: new Set(['p', 'f', 'a']),
        work: new Map([
          ['p', { tasksDone: 1 }],
          ['f', { tasksDone: 2 }],
          ['a', { tasksDone: 9 }],
        ]),
      }),
    );
    expect(lines[1]).toBe('2 of 2');
    expect(lines[6]).toBe('2/2 in · 3 tasks done');
  });

  it('leaves attendance off for people who do not mark it', () => {
    const lines = reportVariables(
      input({ people: [person('d', 'DESIGNER', { onAttendance: false })] }),
    );
    expect(lines[4]).toBe('0 designs · 0 tasks done');
  });

  it('marks a capped overdue count', () => {
    const lines = reportVariables(input({ overdueTasks: 500, overdueCapped: true }));
    expect(lines[9]).toMatch(/^500\+ overdue tasks/);
  });

  it('keeps every value short and free of line breaks', () => {
    const big = 999_999_999;
    const lines = reportVariables(
      input({
        work: new Map([['s1', { calls: big, brochuresSent: big, proposalsSent: big, won: big }]]),
        newLeads: big,
      }),
    );
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(MAX_LINE);
      expect(line).not.toMatch(/[\n\t]/);
    }
    expect(reportText(lines)).toContain('*Sales team:* 1/2 in');
  });
});
