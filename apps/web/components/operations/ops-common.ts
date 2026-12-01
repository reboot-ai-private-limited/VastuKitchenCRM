import type { OpsStageDto } from '@vastu/contracts';
import { ApiError } from '@/lib/api/client';

/** The dialogs the Production tab can open. */
export type OpsDialog =
  | { kind: 'forecast'; stage: OpsStageDto }
  | { kind: 'complete'; stage: OpsStageDto }
  | { kind: 'requirement' }
  | null;

export const opsErrorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
