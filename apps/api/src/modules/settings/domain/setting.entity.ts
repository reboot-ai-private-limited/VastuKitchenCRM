import type { SETTING_GROUPS, SettingKey } from '@vastu/contracts';

export interface SettingDefinition {
  group: (typeof SETTING_GROUPS)[number];
  label: string;
  /** Kept and readable, but not offered on the Settings page (its real home is elsewhere). */
  hidden?: true;
  /** Only a Super admin may change or reset it. */
  superAdminOnly?: true;
  description: string;
  type: 'boolean' | 'number' | 'text' | 'longText';
  /** What applies until an Admin changes it. */
  default: boolean | number | string;
  min?: number;
  max?: number;
  /** Numbers only: must be a whole number. */
  integer?: boolean;
  /** Text only. */
  maxLength?: number;
  /** Text only: extra rules beyond length. Returns what is wrong, or null when fine. */
  check?: (text: string) => string | null;
}

export type SettingRegistry = Record<SettingKey, SettingDefinition>;

/** A value an Admin saved. Only changes are stored; everything else is the registry default. */
export interface StoredSetting {
  key: SettingKey;
  value: boolean | number | string;
  updatedById: string | null;
  updatedAt: Date;
}
