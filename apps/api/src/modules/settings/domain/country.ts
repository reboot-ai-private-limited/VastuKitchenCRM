import type { CountryDto, UpdateCountryBodyDto } from '@vastu/contracts';

export interface CountryRepositoryPort {
  /** In the order they were added. */
  findAll(): Promise<CountryDto[]>;
  /** Adds the ones whose code is not there yet. */
  insertMissing(countries: CountryDto[]): Promise<void>;
  update(code: string, patch: UpdateCountryBodyDto): Promise<boolean>;
}
