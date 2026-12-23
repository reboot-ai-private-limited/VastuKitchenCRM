import {
  BUILT_IN_PHONE_COUNTRIES,
  setPhoneCountries,
  type CountryDto,
  type CreateCountryBodyDto,
  type UpdateCountryBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { CountryRepositoryPort } from '../../domain/country.js';

const builtIn = (code: string) => BUILT_IN_PHONE_COUNTRIES.find((c) => c.code === code);

/**
 * The Admin's country list. Every read or change also puts it into the shared phone rules, which
 * is what request validation reads: call `list()` once at start-up.
 */
export class CountryService {
  constructor(private readonly repo: CountryRepositoryPort) {}

  async list(): Promise<CountryDto[]> {
    let all = await this.repo.findAll();
    if (all.length === 0) {
      await this.repo.insertMissing(
        BUILT_IN_PHONE_COUNTRIES.map(({ code, name, dial, digits }) => ({
          code,
          name,
          dial,
          digits,
          archived: false,
        })),
      );
      all = await this.repo.findAll();
    }
    setPhoneCountries(all);
    return all;
  }

  async create(input: CreateCountryBodyDto): Promise<CountryDto[]> {
    const all = await this.list();
    if (all.some((c) => c.code === input.code))
      throw AppError.conflict('There is already a country with this code.');
    this.assertNameFree(all, input.name);
    // Two countries on one dial code could not be told apart in a saved number.
    if (all.some((c) => c.dial === input.dial))
      throw AppError.conflict('Another country already uses this dial code.');
    await this.repo.insertMissing([{ ...input, archived: false }]);
    return this.list();
  }

  async update(code: string, patch: UpdateCountryBodyDto): Promise<CountryDto[]> {
    const all = await this.list();
    const current = all.find((c) => c.code === code);
    if (!current) throw AppError.notFound('Country not found.');
    if (patch.name !== undefined) this.assertNameFree(all, patch.name, code);
    if (patch.digits !== undefined && patch.digits !== current.digits && builtIn(code))
      throw AppError.badRequest('The number length of India, Bhutan and Nepal is fixed.');
    if (patch.archived && code === 'IN') throw AppError.badRequest('India cannot be archived.');
    await this.repo.update(code, patch);
    return this.list();
  }

  private assertNameFree(all: CountryDto[], name: string, except?: string): void {
    const wanted = name.toLowerCase();
    if (all.some((c) => c.code !== except && c.name.toLowerCase() === wanted))
      throw AppError.conflict('There is already a country with this name.');
  }
}
