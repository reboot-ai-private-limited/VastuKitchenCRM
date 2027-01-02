import { can, permission } from '@/shared/access/permissions.js';
import type { Router } from 'express';
import { env } from '@/config/env.js';
import { logger } from '@/shared/logging/logger.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import {
  BoardUseCase,
  RangeUseCase,
  CheckInUseCase,
  CheckOutUseCase,
  DeleteDayUseCase,
  MyMonthUseCase,
  SetDayUseCase,
  SimulateAttendanceUseCase,
  UserMonthUseCase,
} from './application/usecases/attendance.usecases.js';
import {
  EditSalaryRowUseCase,
  ExportSalaryCsvUseCase,
  FinalizeSalarySheetUseCase,
  GenerateSalarySheetUseCase,
  GetSalarySheetUseCase,
} from './application/usecases/salary.usecases.js';
import {
  GetTargetsUseCase,
  SetTargetUseCase,
  targetsFor,
} from './application/usecases/targets.usecases.js';
import {
  IdentityPeopleNames,
  IdentityStaffDirectory,
  IdentityOnboardingDirectory,
  SettingsGateway,
} from './infrastructure/gateways.adapter.js';
import {
  MongoDocTypeRepository,
  MongoEmployeeCodeConfigRepository,
  MongoEmployeeProfileRepository,
  MongoHrAudit,
  MongoHrPolicyRepository,
} from './infrastructure/mongoHrSettings.adapters.js';
import {
  DeleteHrPolicyVersionUseCase,
  EmployeeProfileUseCases,
  HrPolicyReader,
  ListHrAuditUseCase,
  ListHrPoliciesUseCase,
  PolicyInsightUseCases,
  ResetHrPolicyUseCase,
  SaveHrPolicyUseCase,
} from './application/usecases/hrSettings.usecases.js';
import { HR_POLICIES, type HrPolicyBaselines } from './domain/policy.registry.js';
import {
  DayAdjustUseCases,
  DayLedgerUseCases,
  HolidayUseCases,
  RegularizationUseCases,
} from './application/usecases/dayLedger.usecases.js';
import {
  MongoHolidayRepository,
  MongoRegularizationRepository,
} from './infrastructure/mongoAttendanceExtras.adapters.js';
import { addHrAttendanceRoutes } from './interface/hrAttendance.route.js';
import { addHrLeaveRoutes } from './interface/hrLeave.route.js';
import { addHrPayrollRoutes } from './interface/hrPayroll.route.js';
import { addHrLifecycleRoutes } from './interface/hrLifecycle.route.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { MongoEmployeeDocumentRepository } from './infrastructure/mongoHrSettings.adapters.js';
import { EmployeeDocumentUseCases } from './application/usecases/employeeDocuments.usecases.js';
import { addHrDocumentRoutes } from './interface/hrDocuments.route.js';
import { addHrOnboardingRoutes } from './interface/hrOnboarding.route.js';
import { OnboardingUseCases } from './application/usecases/onboarding.usecases.js';
import { LifecycleUseCases, SettlementCompletion } from './application/usecases/lifecycle.usecases.js';
import { MongoLifecycleEventRepository } from './infrastructure/lifecycle.schema.js';
import { MongoLoanRepository } from './infrastructure/loan.schema.js';
import { LoanUseCases } from './application/usecases/loan.usecases.js';
import { addHrLoanRoutes } from './interface/hrLoan.route.js';
import { PayrollUseCases } from './application/usecases/payroll.usecases.js';
import { MongoPayrollRepository } from './infrastructure/mongoPayroll.adapters.js';
import type { PayrollLockPort } from './domain/ports.js';
import { payrollLocked } from './application/usecases/payroll.usecases.js';
import { LeaveUseCases } from './application/usecases/leave.usecases.js';
import {
  MongoLeaveLedgerRepository,
  MongoLeaveRequestRepository,
  MongoLeaveTypeRepository,
} from './infrastructure/mongoLeave.adapters.js';
import { SalaryStructureUseCases } from './application/usecases/salaryStructure.usecases.js';
import {
  MongoSalaryRevisionRepository,
  MongoSalaryTemplateRepository,
} from './infrastructure/mongoSalaryStructure.adapters.js';
import { DocumentTypeUseCases } from './application/usecases/documentTypes.usecases.js';
import { EmployeeCodeUseCases } from './application/usecases/employeeCode.usecases.js';
import { HrReportUseCases } from './application/usecases/reports.usecases.js';
import { addHrReportRoutes } from './interface/hrReports.route.js';
import { DepartmentUseCases } from './application/usecases/departments.usecases.js';
import { MongoDepartmentRepository } from './infrastructure/department.schema.js';
import { addHrDepartmentRoutes } from './interface/hrDepartments.route.js';
import { LetterUseCases } from './application/usecases/letters.usecases.js';
import { MongoGeneratedLetterRepository, MongoLetterTemplateRepository } from './infrastructure/letters.schema.js';
import { addHrLetterRoutes } from './interface/hrLetters.route.js';
import { addHrBiometricRoutes } from './interface/hrBiometric.route.js';
import { PunchSyncUseCases } from './application/usecases/punchSync.usecases.js';
import { PunchPushUseCases } from './application/usecases/punchPush.usecases.js';
import { BiometricUseCases, WorkLocationUseCases } from './application/usecases/biometric.usecases.js';
import {
  MongoBiometricDeviceRepository,
  MongoEmployeeBiometricRepository,
  MongoPunchSyncLogRepository,
  MongoPunchPushRepository,
  MongoRemovedDayRepository,
  MongoDayAdjustmentRepository,
  MongoOvertimeDecisionRepository,
  MongoWorkLocationRepository,
} from './infrastructure/biometric.schema.js';
import { NoBiometricProvider, SalaryBoxProvider } from './infrastructure/salarybox.provider.js';
import { buildHrSettingsRouter } from './interface/hrSettings.route.js';
import {
  MongoAttendanceRepository,
  MongoSalaryRepository,
  MongoSalesTargetRepository,
} from './infrastructure/mongoHr.adapters.js';
import * as c from './interface/hr.controller.js';
import {
  buildAttendanceRouter,
  buildSalaryRouter,
  buildTargetsRouter,
} from './interface/hr.route.js';
import type { HrPublicContract, HrUserAttendance } from './hr.public.js';
import { NO_MAIL, SmtpMailSender } from '@/shared/mail/smtpMail.adapter.js';
import { PayslipMailUseCases } from './application/usecases/payslipMail.usecases.js';
import { MongoPayslipMailRepository } from './infrastructure/payslipMail.schema.js';
import { renderPayslipPdf } from './infrastructure/payslipPdf.js';
import { ExpenseUseCases } from './application/usecases/expense.usecases.js';
import { MongoExpenseRepository } from './infrastructure/expense.schema.js';
import { addHrExpenseRoutes } from './interface/hrExpense.route.js';

export interface HrContainer {
  contract: HrPublicContract;
  /** The scheduled punch import (a no-op until a biometric service is connected). */
  processExits: () => Promise<number>;
  syncPunches: () => Promise<unknown>;
  /** Sends payslip emails that are waiting (queued, or due for another try). */
  sendQueuedMail: () => Promise<unknown>;
  /** Mounted at `/api/attendance`. */
  buildAttendanceRouter: () => Router;
  /** Mounted at `/api/salary`. */
  buildSalaryRouter: () => Router;
  /** Mounted at `/api/targets`. */
  buildTargetsRouter: () => Router;
  /** Mounted at `/api/hr`: HR Settings (dated policies), employee HR profiles, the HR audit. */
  buildHrSettingsRouter: () => Router;
}

export interface HrDeps {
  events?: Pick<import('@/shared/events/appEvents.js').EventBus, 'emit'>;
  /** Other modules' public contracts: the only ways HR reaches them. */
  identity: IdentityPublicContract;
  settings: SettingsPublicContract;
  /** Where HR documents (ID proofs, offer letters) are stored. */
  storage: StoragePort;
}

export function buildHrContainer(deps: HrDeps): HrContainer {
  // 1. Adapters
  const attendance = new MongoAttendanceRepository();
  const salary = new MongoSalaryRepository();
  const targets = new MongoSalesTargetRepository();
  const staff = new IdentityStaffDirectory(deps.identity);
  const settings = new SettingsGateway(deps.settings);
  const clock = createBusinessClock(env.BUSINESS_TIMEZONE);

  // The day ledger is built further down; the board and the range read it when they are asked.
  const ledgerDays = { daysBetween: (from: string, to: string) => dayLedger.daysBetween(from, to) };
  const board = new BoardUseCase(staff, attendance, settings, clock, ledgerDays);

  // HR Settings (ADR-0013)
  const policies = new MongoHrPolicyRepository();
  const audit = new MongoHrAudit();
  const people = new IdentityPeopleNames(deps.identity);
  // The company weekly-off setting stays the "always" value under dated changes.
  const baselines: HrPolicyBaselines = { weeklyOff: async () => ({ rule: await settings.weeklyOff() }) };
  const listPolicies = new ListHrPoliciesUseCase(policies, people, HR_POLICIES, clock, baselines);
  const policyReader = new HrPolicyReader(policies, HR_POLICIES, baselines);
  const profiles = new MongoEmployeeProfileRepository();
  const salaryStructure = new SalaryStructureUseCases(
    new MongoSalaryTemplateRepository(),
    new MongoSalaryRevisionRepository(),
    staff,
    profiles,
    policyReader,
    people,
    audit,
    clock,
  );
  // A finalized payroll month is locked: its days, leave and holidays no longer change.
  const payrollRepo = new MongoPayrollRepository();
  const lock: PayrollLockPort = {
    isLocked: (month, userId) => payrollLocked(payrollRepo, month, userId),
  };
  const savePolicy = new SaveHrPolicyUseCase(policies, audit, HR_POLICIES, clock, listPolicies, lock);
  const leaveLedger = new MongoLeaveLedgerRepository();
  const lifecycleEvents = new MongoLifecycleEventRepository();
  const loanRepo = new MongoLoanRepository();
  const leave = new LeaveUseCases(
    new MongoLeaveTypeRepository(),
    leaveLedger,
    new MongoLeaveRequestRepository(),
    staff,
    profiles,
    settings,
    policyReader,
    people,
    audit,
    clock,
    lock,
  );
  // Declared here, built below once the biometric provider exists.
  const changed = (userId: string, date: string) => {
    void punchPush.push(userId, date).catch((cause: unknown) => logger.error({ err: String(cause) }, 'could not record a punch push'));
  };
  const removedDays = new MongoRemovedDayRepository();
  const setDay = new SetDayUseCase(staff, attendance, settings, clock, lock, changed, removedDays);
  const dayAdjustments = new MongoDayAdjustmentRepository();
  const dayLedger = new DayLedgerUseCases(staff, attendance, settings, policyReader, clock, leave, profiles, dayAdjustments);
  const mailSender =
    env.SMTP_USER && env.SMTP_PASS
      ? new SmtpMailSender({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          user: env.SMTP_USER,
          // Google shows an app password in groups of four; the spaces are not part of it.
          pass: env.SMTP_PASS.replace(/\s+/g, ''),
          fromName: async () => (await deps.settings.get('company.name')) || 'HR',
        })
      : NO_MAIL;
  const payslipMail: PayslipMailUseCases = new PayslipMailUseCases(
    new MongoPayslipMailRepository(),
    payrollRepo,
    profiles,
    mailSender,
    (id) => payroll.payslip({ id: '', canViewAll: true }, id),
    renderPayslipPdf,
    clock,
  );
  const expenseRepo = new MongoExpenseRepository();
  const completion = new SettlementCompletion(
    profiles, lifecycleEvents,
    { setActive: (userId, active) => deps.identity.setStaffActive(userId, active) },
    (userId, runId, revision, date, actorId, encashed) => leave.recordExitPayout(userId, runId, revision, date, actorId, encashed),
    clock,
  );
  const payroll: PayrollUseCases = new PayrollUseCases(
    payrollRepo,
    staff,
    profiles,
    new MongoSalaryRevisionRepository(),
    new MongoSalaryTemplateRepository(),
    dayLedger,
    policyReader,
    leaveLedger,
    people,
    audit,
    clock,
    async () => ({ name: await deps.settings.get('company.name'), address: await deps.settings.get('company.address') }),
    {
      exitBalances: (userId) => leave.exitBalances(userId),
      completed: (input) => completion.completed(input),
      reversePayout: (userId, runId, revision, actorId) => leave.reverseExitPayout(userId, runId, revision, actorId),
    },
    loanRepo,
    new MongoOvertimeDecisionRepository(),
    payslipMail,
    expenseRepo,
  );
  const expenses = new ExpenseUseCases(
    expenseRepo,
    staff,
    deps.storage,
    people,
    audit,
    clock,
    async () => ({
      enabled: await deps.settings.get('hr.expenses'),
      payWithSalary: await deps.settings.get('hr.expensePayWithSalary'),
      proofAbove: await deps.settings.get('hr.expenseProofAbove'),
    }),
    (userId) => payroll.syncExpenses(userId),
  );
  const loans = new LoanUseCases(loanRepo, payrollRepo, staff, people, audit, clock);
  const departmentRepo = new MongoDepartmentRepository();
  const lifecycle = new LifecycleUseCases(profiles, lifecycleEvents, staff, policyReader, people, audit, clock, payroll, departmentRepo, deps.events);
  const locationRepo = new MongoWorkLocationRepository();
  const deviceRepo = new MongoBiometricDeviceRepository();
  const personBio = new MongoEmployeeBiometricRepository();
  const provider = env.SALARYBOX_API_KEY
    ? new SalaryBoxProvider(env.SALARYBOX_API_KEY, env.SALARYBOX_BASE_URL)
    : new NoBiometricProvider();
  const punchSync = new PunchSyncUseCases(provider, personBio, attendance, lock, new MongoPunchSyncLogRepository(), audit, clock, removedDays);
  const punchPush = new PunchPushUseCases(provider, personBio, attendance, new MongoPunchPushRepository(), staff, clock, () => deps.settings.get('hr.salaryboxWriteBack'));
  const myMonth = new MyMonthUseCase(staff, attendance, settings, clock);
  const getSalarySheet = new GetSalarySheetUseCase(salary);
  const generateSalarySheet = new GenerateSalarySheetUseCase(
    staff,
    attendance,
    salary,
    settings,
    clock,
    salaryStructure,
  );
  const editSalaryRow = new EditSalaryRowUseCase(salary, clock);
  const finalizeSalarySheet = new FinalizeSalarySheetUseCase(salary, clock);
  const getTargets = new GetTargetsUseCase(targets);
  const setTarget = new SetTargetUseCase(staff, targets, clock);
  const toLeaveViewer = (actor: { id: string; role: Parameters<typeof can>[0]; isLead?: boolean }) => ({
    id: actor.id,
    role: actor.role,
    isLead: actor.isLead,
    canViewAll: can(actor.role, 'leave', 'VIEW') && permission(actor.role, 'leave').scope === 'ALL',
    canEditAll: can(actor.role, 'leave', 'EDIT') && permission(actor.role, 'leave').scope === 'ALL',
  });

  return {
    processExits: () => completion.processDue(),
    sendQueuedMail: () => payslipMail.drain(),
    syncPunches: () => (provider.configured() ? punchSync.sync(null) : Promise.resolve(null)),
    contract: {
      departmentNames: async () => new Map((await departmentRepo.list()).map(d => [d.id, d.name])),
      async salesReports(managerId) {
        const ids = await profiles.directReports(managerId);
        if (!ids.length) return [];
        const users = await deps.identity.getUserSummaries([managerId, ...ids]);
        if (!users.some((u) => u.id === managerId && u.active && u.role === 'SALES' && u.isLead)) return [];
        return users.filter((u) => u.id !== managerId && u.active && u.role === 'SALES').map((u) => u.id);
      },
      async dayCounts(date) {
        const b = await board.execute(date);
        return {
          date: b.date,
          offDay: b.offDay,
          tracked: b.items.length,
          present: b.counts.present,
          absent: b.counts.absent,
        };
      },
      async latestStaffPunch(employee) {
        const key = employee.trim().toLowerCase();
        const matches = (await staff.all())
          .filter((s) => s.id === key || s.name.trim().toLowerCase() === key)
          .map(({ id, name, designation }) => ({ id, name, designation }));
        const punch = matches.length === 1
          ? await attendance.latestPunch(matches[0]!.id, clock.now())
          : null;
        return { matches, punch };
      },
      async attendanceSummary(from, to) {
        const by = new Map<string, HrUserAttendance>();
        for (const r of await attendance.forRange(from, to)) {
          const row = by.get(r.userId) ?? {
            userId: r.userId,
            daysPresent: 0,
            inAt: null,
            outAt: null,
          };
          row.daysPresent++;
          if (!row.inAt || r.inAt < row.inAt) row.inAt = r.inAt;
          if (r.outAt && (!row.outAt || r.outAt > row.outAt)) row.outAt = r.outAt;
          by.set(r.userId, row);
        }
        return [...by.values()];
      },
      targetsForMonth: (month) => targetsFor(targets, month),
      getMyAttendanceMonth: (actor, month) => myMonth.execute(actor, month),
      getAttendanceBoard: (date) => board.execute(date),
      setAttendanceDay: (actor, userId, date, body) => setDay.execute(actor, userId, date, body),
      getPersonLeave: (actor, userId) => leave.personLeave(toLeaveViewer(actor), userId),
      listLeaveRequests: (actor, view, status) => leave.list(toLeaveViewer(actor), view, status),
      requestLeave: (actor, body) => leave.request(toLeaveViewer(actor), body),
      decideLeave: (actor, id, decision, note) =>
        leave.decide(toLeaveViewer(actor), id, decision, note),
      getSalarySheet: (month) => getSalarySheet.execute(month),
      generateSalarySheet: (month) => generateSalarySheet.execute(month),
      editSalaryRow: (actorId, month, userId, body) =>
        editSalaryRow.execute(actorId, month, userId, body),
      finalizeSalarySheet: (actorId, month) => finalizeSalarySheet.execute(actorId, month),
      getTargetsSheet: (month) => getTargets.execute(month),
      setTarget: (actorId, month, userId, amount) =>
        setTarget.execute(actorId, month, userId, { amount }),
      listPolicies: () => listPolicies.execute(),
      savePolicy: (actorId, type, body) => savePolicy.execute(actorId, type, body),
    },
    buildAttendanceRouter: () =>
      buildAttendanceRouter({
        checkIn: c.makeCheckIn(new CheckInUseCase(staff, attendance, settings, clock)),
        checkOut: c.makeCheckOut(new CheckOutUseCase(staff, attendance, settings, clock)),
        myMonth: c.makeMyMonth(myMonth),
        board: c.makeBoard(board),
        range: c.makeRange(new RangeUseCase(staff, attendance, settings, clock, ledgerDays)),
        userMonth: c.makeUserMonth(new UserMonthUseCase(staff, attendance, settings, clock)),
        setDay: c.makeSetDay(setDay),
        deleteDay: c.makeDeleteDay(new DeleteDayUseCase(attendance, lock, changed, removedDays)),
        simulate: c.makeSimulate(new SimulateAttendanceUseCase(staff, attendance, settings, clock)),
      }),
    buildSalaryRouter: () =>
      buildSalaryRouter({
        get: c.makeGetSheet(getSalarySheet),
        generate: c.makeGenerate(generateSalarySheet),
        edit: c.makeEditRow(editSalaryRow),
        finalize: c.makeFinalize(finalizeSalarySheet),
        exportCsv: c.makeExportCsv(new ExportSalaryCsvUseCase(salary)),
      }),
    buildHrSettingsRouter: () => {
      const router = buildHrSettingsRouter({
        insight: new PolicyInsightUseCases(policies, staff, people, HR_POLICIES, clock, baselines),
        list: listPolicies,
        save: savePolicy,
        reset: new ResetHrPolicyUseCase(savePolicy, HR_POLICIES, clock, baselines),
        deleteVersion: new DeleteHrPolicyVersionUseCase(policies, audit, clock, listPolicies),
        profiles: new EmployeeProfileUseCases(
          profiles,
          staff,
          people,
          policyReader,
          audit,
          clock,
          lifecycleEvents,
          deps.events,
        ),
        audit: new ListHrAuditUseCase(audit, people),
        salary: salaryStructure,
        employeeCode: new EmployeeCodeUseCases(new MongoEmployeeCodeConfigRepository(), profiles),
      });
      addHrAttendanceRoutes(router, {
        holidays: new HolidayUseCases(new MongoHolidayRepository(), audit, clock, lock),
        ledger: dayLedger,
        overtime: { sheet: (m) => payroll.overtimeSheet(m), person: (v, u, m) => payroll.overtimeOfPerson(v, u, m) },
        dayAdjust: new DayAdjustUseCases(staff, dayAdjustments, audit, clock, lock),
        regularizations: new RegularizationUseCases(
          new MongoRegularizationRepository(),
          staff,
          attendance,
          setDay,
          people,
          audit,
          clock,
        ),
      });
      addHrLeaveRoutes(router, leave);
      addHrPayrollRoutes(router, payroll, payslipMail);
      addHrExpenseRoutes(router, expenses);
      addHrLifecycleRoutes(router, lifecycle, payroll);
      addHrLoanRoutes(router, loans);
      addHrReportRoutes(router, new HrReportUseCases(staff, profiles, departmentRepo));
      addHrLetterRoutes(router, new LetterUseCases(new MongoLetterTemplateRepository(), new MongoGeneratedLetterRepository(), staff, profiles, audit, clock));
      addHrDepartmentRoutes(router, new DepartmentUseCases(departmentRepo, profiles, audit, clock));
      addHrBiometricRoutes(
        router,
        new WorkLocationUseCases(locationRepo, deviceRepo, personBio, audit, clock),
        new BiometricUseCases(provider, deviceRepo, locationRepo, personBio, staff, audit, clock),
        punchSync,
        punchPush,
      );
      const documentRepo = new MongoEmployeeDocumentRepository();
      const docTypes = new MongoDocTypeRepository();
      const documents = new EmployeeDocumentUseCases(documentRepo, docTypes, deps.storage, staff, people, audit, clock);
      addHrDocumentRoutes(router, documents, new DocumentTypeUseCases(docTypes, audit, clock));
      addHrOnboardingRoutes(
        router,
        new OnboardingUseCases(
          new IdentityOnboardingDirectory(deps.identity),
          profiles,
          new MongoSalaryRevisionRepository(),
          policies,
          audit,
          clock,
          (userId) => documentRepo.count(userId),
          (userId) => documents.forget(userId),
          (userId) => documents.missing(userId),
        ),
      );
      return router;
    },
    buildTargetsRouter: () =>
      buildTargetsRouter({
        get: c.makeGetTargets(getTargets),
        set: c.makeSetTarget(setTarget),
      }),
  };
}
