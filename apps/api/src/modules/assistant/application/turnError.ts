import { AppError } from '@/shared/errors/AppError.js';

export function getAssistantTurnErrorMessage(error: unknown): string {
  if (error instanceof AppError && error.statusCode < 500) return error.message;
  return 'I ran into a problem and could not finish your request. If you asked me to change anything, check the CRM before sending the request again.';
}
