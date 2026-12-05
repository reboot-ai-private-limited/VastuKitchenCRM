import type {
  DayLedgerDto,
  DecideLeaveBodyDto,
  DecideRegularizationBodyDto,
  HolidayDto,
  LeaveQuoteDto,
  LedgerMonthDto,
  LeaveRequestBodyDto,
  LeaveRequestDto,
  MyPayslipsDto,
  OvertimeMonthDto,
  PayslipDto,
  PermissionRow,
  PersonLeaveDto,
  RegularizationDto,
  RequestRegularizationBodyDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

const enc = encodeURIComponent;

/** What the signed-in person may open: their row of the roles & permissions matrix. */
export const getMyPermissions = (signal?: AbortSignal) =>
  request<PermissionRow>('GET', '/access/me', undefined, { signal });

// ---- day ledger, overtime, holidays ----

/** A person's month as payroll sees it: status, paid and unpaid days per day. Own, or anyone with Attendance: view all. */
export const getDayLedger = (userId: string, month: string, signal?: AbortSignal) =>
  request<DayLedgerDto>(
    'GET',
    `/hr/employees/${enc(userId)}/day-ledger?month=${enc(month)}`,
    undefined,
    { signal },
  );

/** Everyone's month in one list: the day ledger summed up per person (needs Attendance: view all). */
export const getLedgerMonth = (month: string, signal?: AbortSignal) =>
  request<LedgerMonthDto>('GET', `/hr/day-ledger?month=${enc(month)}`, undefined, { signal });

export const getOvertime = (userId: string, month: string, signal?: AbortSignal) =>
  request<OvertimeMonthDto>(
    'GET',
    `/hr/employees/${enc(userId)}/overtime?month=${enc(month)}`,
    undefined,
    { signal },
  );

export const listHolidays = (year: number, signal?: AbortSignal) =>
  request<HolidayDto[]>('GET', `/hr/holidays?year=${year}`, undefined, { signal });

// ---- attendance corrections ----

export type RequestView = 'mine' | 'inbox';

export const listRegularizations = (
  view: RequestView,
  status?: RegularizationDto['status'],
  signal?: AbortSignal,
) =>
  request<RegularizationDto[]>(
    'GET',
    `/hr/regularizations?view=${view}${status ? `&status=${status}` : ''}`,
    undefined,
    { signal },
  );

export const requestRegularization = (body: RequestRegularizationBodyDto) =>
  request<RegularizationDto>('POST', '/hr/regularizations', body);

export const decideRegularization = (id: string, body: DecideRegularizationBodyDto) =>
  request<RegularizationDto>('POST', `/hr/regularizations/${enc(id)}/decide`, body);

export const cancelRegularization = (id: string) =>
  request<RegularizationDto>('POST', `/hr/regularizations/${enc(id)}/cancel`, {});

// ---- leave ----

export const getPersonLeave = (userId: string, signal?: AbortSignal) =>
  request<PersonLeaveDto>('GET', `/hr/employees/${enc(userId)}/leave`, undefined, { signal });

/** The days a request would use and the balance left, without asking. */
export const quoteLeave = (body: LeaveRequestBodyDto, signal?: AbortSignal) =>
  request<LeaveQuoteDto>('POST', '/hr/leave/quote', body, { signal });

export const requestLeave = (body: LeaveRequestBodyDto) =>
  request<LeaveRequestDto>('POST', '/hr/leave/requests', body);

export const listLeaveRequests = (
  view: RequestView | 'all',
  status?: LeaveRequestDto['status'],
  signal?: AbortSignal,
) =>
  request<LeaveRequestDto[]>(
    'GET',
    `/hr/leave/requests?view=${view}${status ? `&status=${status}` : ''}`,
    undefined,
    { signal },
  );

export const decideLeave = (id: string, body: DecideLeaveBodyDto) =>
  request<LeaveRequestDto>('POST', `/hr/leave/requests/${enc(id)}/decide`, body);

export const cancelLeave = (id: string) =>
  request<LeaveRequestDto>('POST', `/hr/leave/requests/${enc(id)}/cancel`, {});

// ---- payslips ----

export const listMyPayslips = (signal?: AbortSignal) =>
  request<MyPayslipsDto>('GET', '/hr/payslips/me', undefined, { signal });

export const getPayslip = (id: string, signal?: AbortSignal) =>
  request<PayslipDto>('GET', `/hr/payslips/${enc(id)}`, undefined, { signal });
