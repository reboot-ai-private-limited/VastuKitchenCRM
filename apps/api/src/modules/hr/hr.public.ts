import type {
  AttendanceDayDto,
  AttendanceMonthDto,
  BoardDto,
  HrPolicyDto,
  HrPolicyType,
  LeaveRequestDto,
  PersonLeaveDto,
  RoleName,
  SalarySheetDto,
  SetDayBodyDto,
  TargetsSheetDto,
  UpdateSalaryBodyDto,
} from '@vastu/contracts';

export interface HrDayCounts {
  date: string;
  /** The weekly off: nobody is expected. */
  offDay: boolean;
  /** Active staff on GPS or biometric tracking. */
  tracked: number;
  present: number;
  absent: number;
}

export interface HrUserAttendance {
  userId: string;
  /** Days with an in-time in the range. */
  daysPresent: number;
  /** The earliest in-time and the latest out-time in the range. */
  inAt: Date | null;
  outAt: Date | null;
}

export interface HrTarget {
  userId: string;
  amount: number;
  /** The earlier month it was carried from; null when set for the month asked. */
  carriedFrom: string | null;
}

/** The only thing another module may import from `hr/`. */
export interface HrPublicContract {
  departmentNames(): Promise<Map<string, string>>;
  salesReports(managerId: string): Promise<string[]>;
  /** Who is present and absent on this business day (`YYYY-MM-DD`). */
  dayCounts(date: string): Promise<HrDayCounts>;
  /** Latest recorded punch for one unambiguous staff name or ID, across all dates. */
  latestStaffPunch(employee: string): Promise<{
    matches: Array<{ id: string; name: string; designation: string | null }>;
    punch: { date: string; inAt: string; outAt: string | null; method: string } | null;
  }>;
  /** Attendance of everyone who has any in `from..to` (inclusive business dates). */
  attendanceSummary(from: string, to: string): Promise<HrUserAttendance[]>;
  /** Rupee sales targets for a month (`YYYY-MM`), carried forward from earlier months. */
  targetsForMonth(month: string): Promise<HrTarget[]>;
  getMyAttendanceMonth(
    actor: { id: string; role: RoleName; isLead?: boolean },
    month?: string,
  ): Promise<AttendanceMonthDto>;
  getAttendanceBoard(date?: string): Promise<BoardDto>;
  setAttendanceDay(
    actor: { id: string; role: RoleName; isLead?: boolean },
    userId: string,
    date: string,
    body: SetDayBodyDto,
  ): Promise<AttendanceDayDto>;
  getPersonLeave(
    actor: { id: string; role: RoleName; isLead?: boolean },
    userId: string,
  ): Promise<PersonLeaveDto>;
  listLeaveRequests(
    actor: { id: string; role: RoleName; isLead?: boolean },
    view: 'mine' | 'inbox' | 'all',
    status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED',
  ): Promise<LeaveRequestDto[]>;
  requestLeave(
    actor: { id: string; role: RoleName; isLead?: boolean },
    body: { typeCode: string; from: string; to: string; halfDay: boolean; reason: string },
  ): Promise<LeaveRequestDto>;
  decideLeave(
    actor: { id: string; role: RoleName; isLead?: boolean },
    requestId: string,
    decision: 'APPROVE' | 'REJECT',
    note: string | null,
  ): Promise<LeaveRequestDto>;
  getSalarySheet(month: string): Promise<SalarySheetDto>;
  generateSalarySheet(month: string): Promise<SalarySheetDto>;
  editSalaryRow(
    actorId: string,
    month: string,
    userId: string,
    body: UpdateSalaryBodyDto,
  ): Promise<SalarySheetDto>;
  finalizeSalarySheet(actorId: string, month: string): Promise<SalarySheetDto>;
  getTargetsSheet(month: string): Promise<TargetsSheetDto>;
  setTarget(actorId: string, month: string, userId: string, amount: number): Promise<TargetsSheetDto>;
  listPolicies(): Promise<HrPolicyDto[]>;
  savePolicy(
    actorId: string,
    type: HrPolicyType,
    body: {
      effectiveFrom: string;
      payload: unknown;
      scope: { level: 'ORG' | 'EMPLOYMENT_TYPE' | 'ROLE' | 'EMPLOYEE'; ref: string | null };
      note: string | null;
    },
  ): Promise<HrPolicyDto>;
}
