import type { BusinessClock } from '@/shared/time/businessClock.js';
import type { ReportSources } from '../../domain/ports.js';
import { reportVariables, type Work } from '../../domain/report.js';

/** Overdue to-dos counted at most this far back and this many. */
const OVERDUE_LOOKBACK_DAYS = 90;
const OVERDUE_CAP = 500;
const WON_CAP = 2000;

/** Today so far, as the template's values. */
export class BuildReportUseCase {
  constructor(
    private readonly src: ReportSources,
    private readonly clock: BusinessClock,
  ) {}

  async execute(): Promise<string[]> {
    const now = this.clock.now();
    const date = this.clock.dateOf(now);
    const from = this.clock.at(date, '00:00');
    const { leads, todos, gatepass, complaints, hr, directory } = this.src;
    const [staff, attendance, calls, counts, won, leadWork, done, passes, overdue, complaintCounts] =
      await Promise.all([
        directory.getStaff(),
        hr.attendanceSummary(date, date),
        leads.callStats(from, now),
        leads.dashboardCounts(from, now),
        leads.wonLeads(from, now, WON_CAP),
        leads.dailyWork(from, now),
        todos.completedCounts(from, now),
        gatepass.madeCounts(from, now),
        todos.findOverdue({ lookbackDays: OVERDUE_LOOKBACK_DAYS, limit: OVERDUE_CAP }),
        complaints.countByStatus(),
      ]);

    const work = new Map<string, Partial<Work>>();
    const add = (userId: string, more: Partial<Work>) => {
      const row = work.get(userId) ?? {};
      for (const [key, n] of Object.entries(more) as Array<[keyof Work, number]>)
        row[key] = (row[key] ?? 0) + n;
      work.set(userId, row);
    };
    for (const c of calls) add(c.userId, { calls: c.calls });
    for (const { userId, ...more } of leadWork) add(userId, more);
    for (const w of won) if (w.assignedToId) add(w.assignedToId, { won: 1 });
    for (const d of done) add(d.userId, { tasksDone: d.done });
    for (const p of passes) add(p.userId, { gatePasses: p.passes });

    return reportVariables({
      date,
      people: staff.map((s) => ({
        userId: s.id,
        role: s.role,
        active: s.active,
        onAttendance: s.attendanceType !== null,
      })),
      present: new Set(attendance.filter((a) => a.daysPresent > 0).map((a) => a.userId)),
      work,
      newLeads: counts.createdInRange,
      overdueTasks: overdue.length,
      overdueCapped: overdue.length >= OVERDUE_CAP,
      openComplaints: complaintCounts.OPEN + complaintCounts.ASSIGNED,
    });
  }
}
