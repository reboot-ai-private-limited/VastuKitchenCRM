import { describe, expect, it } from 'vitest';
import type { EmployeeProfile, EmployeeProfileRepositoryPort, StaffDirectoryPort } from '../../domain/ports.js';
import { HrReportUseCases } from './reports.usecases.js';

describe('employee register', () => {
  it('joins staff with their profile, names the manager and sorts by code', async () => {
    const staff: StaffDirectoryPort = {
      async all() {
        return [
          { id: 'u1', name: 'Zed', phone: '9000000011', role: 'SALES', designation: 'Executive', employmentType: 'SALARIED', active: true },
          { id: 'u2', name: 'Amit', phone: null, role: 'DESIGNER', designation: 'Designer', employmentType: 'SALARIED', active: true },
        ] as never;
      },
      async one() { return null; },
    };
    const profiles = { async all() { return [{ userId: 'u1', employeeCode: 'VK002', joiningDate: '2025-01-01', reportingManagerId: 'u2', status: 'ACTIVE' } as EmployeeProfile]; } } as unknown as EmployeeProfileRepositoryPort;
    const { rows } = await new HrReportUseCases(staff, profiles).employeeRegister();
    expect(rows.map((r) => r.name)).toEqual(['Zed', 'Amit']); // coded first, uncoded last
    expect(rows[0]).toMatchObject({ employeeCode: 'VK002', reportingManager: 'Amit', joiningDate: '2025-01-01' });
    expect(rows[1]).toMatchObject({ employeeCode: null, status: 'ACTIVE', phone: null });
  });
});
