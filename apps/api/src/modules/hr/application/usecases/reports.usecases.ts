import type { EmployeeRegisterDto } from '@vastu/contracts';
import type { DepartmentRepositoryPort, EmployeeProfileRepositoryPort, StaffDirectoryPort } from '../../domain/ports.js';

/** Read-only reports that join staff with their HR records. */
export class HrReportUseCases {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly departments?: DepartmentRepositoryPort,
  ) {}

  async employeeRegister(): Promise<EmployeeRegisterDto> {
    const [people, profiles, depts] = await Promise.all([this.staff.all(), this.profiles.all(), this.departments?.list() ?? Promise.resolve([])]);
    const deptName = new Map(depts.map((d) => [d.id, d.name]));
    const byId = new Map(profiles.map((p) => [p.userId, p]));
    const name = new Map(people.map((s) => [s.id, s.name]));
    const rows = people
      .map((s) => {
        const p = byId.get(s.id);
        return {
          userId: s.id,
          employeeCode: p?.employeeCode ?? null,
          name: s.name,
          phone: s.phone ?? null,
          department: p?.departmentId ? (deptName.get(p.departmentId) ?? null) : null,
          designation: s.designation,
          role: s.role,
          employmentType: s.employmentType,
          joiningDate: p?.joiningDate ?? null,
          confirmedOn: p?.confirmedOn ?? null,
          workState: p?.workState ?? null,
          reportingManager: p?.reportingManagerId ? (name.get(p.reportingManagerId) ?? null) : null,
          status: p?.status ?? ('ACTIVE' as const),
          lastWorkingDay: p?.lastWorkingDay ?? null,
          active: s.active,
        };
      })
      .sort(
        (a, b) =>
          Number(a.employeeCode === null) - Number(b.employeeCode === null) ||
          (a.employeeCode ?? '').localeCompare(b.employeeCode ?? '') ||
          a.name.localeCompare(b.name),
      );
    return { rows };
  }
}
