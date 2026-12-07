import type { RoleName } from '@vastu/contracts';
import type { Request, RequestHandler } from 'express';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type {
  ListSettingsUseCase,
  ResetSettingUseCase,
  UpdateSettingsUseCase,
} from '../application/usecases/settings.usecases.js';

const me = (req: Request): string => {
  if (!req.user) throw AppError.unauthenticated();
  return req.user.sub;
};

/** Whether the caller is a Super admin (asked of identity). */
export type IsSuperAdmin = (actor: { role: RoleName; isLead: boolean }) => Promise<boolean>;

const isSuperOf = (req: Request, check: IsSuperAdmin) => (req.user ? check(req.user) : Promise.resolve(false));

export const makeListSettings = (uc: ListSettingsUseCase, check: IsSuperAdmin): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.execute(await isSuperOf(req, check)), 'OK');
  });

export const makeUpdateSettings = (uc: UpdateSettingsUseCase, check: IsSuperAdmin): RequestHandler =>
  asyncHandler(async (req, res) => {
    const userId = me(req);
    sendSuccess(req, res, await uc.execute(userId, req.body.values, await isSuperOf(req, check)), 'Settings saved.');
  });

export const makeResetSetting = (uc: ResetSettingUseCase, check: IsSuperAdmin): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.execute(String(req.params['key']), await isSuperOf(req, check)), 'Reset to the default.');
  });
