import { DEFAULT_EMPLOYEE_CODE_CONFIG, type EmployeeCodeConfigDto, type NextEmployeeCodeDto } from '@vastu/contracts';
import { nextEmployeeCode } from '../../domain/employeeCode.js';
import type { EmployeeCodeConfigRepositoryPort, EmployeeProfileRepositoryPort } from '../../domain/ports.js';

/** The employee-code format (HR settings) and the next free code, suggested when adding someone. */
export class EmployeeCodeUseCases {
  constructor(
    private readonly config: EmployeeCodeConfigRepositoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
  ) {}

  async get(): Promise<EmployeeCodeConfigDto> {
    return (await this.config.get()) ?? DEFAULT_EMPLOYEE_CODE_CONFIG;
  }

  async save(input: EmployeeCodeConfigDto): Promise<EmployeeCodeConfigDto> {
    await this.config.save(input);
    return input;
  }

  /** Drafts count too, so two people being added at once are not offered the same code. */
  async next(): Promise<NextEmployeeCodeDto> {
    const [config, all] = await Promise.all([this.get(), this.profiles.all()]);
    return { code: nextEmployeeCode(config, all.map((p) => p.employeeCode)) };
  }
}
