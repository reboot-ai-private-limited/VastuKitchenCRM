import type { SettingDto, SettingKey, SettingValue } from '@vastu/contracts';

/**
 * The only thing another module may import from `settings/`. Typed by key: a boolean setting
 * returns a boolean. Always returns a usable value (the default when nothing is saved).
 */
export interface SettingsPublicContract {
  get<K extends SettingKey>(key: K): Promise<SettingValue<K>>;
}

export interface SettingsAdminPublicContract extends SettingsPublicContract {
  listAll(): Promise<SettingDto[]>;
  updateValues(actorId: string, values: Record<string, unknown>): Promise<SettingDto[]>;
}
