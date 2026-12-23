import { z } from 'zod';

/** The WhatsApp message as it would read now, and what still stops it from being sent. */
export const dailyReportPreviewSchema = z.object({
  text: z.string(),
  /** Null when it can be sent. */
  problem: z.string().nullable(),
});
export type DailyReportPreviewDto = z.infer<typeof dailyReportPreviewSchema>;
