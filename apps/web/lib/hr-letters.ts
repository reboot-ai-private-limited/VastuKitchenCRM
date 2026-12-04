/** Letter templates with {{placeholders}}, filled from the employee register and company settings. */
export const LETTERS = [
  {
    id: 'offer',
    label: 'Offer letter',
    body: `Dear {{name}},

We are pleased to offer you the position of {{designation}} at {{company}}, with effect from {{joining}}.

Your terms of employment, salary and benefits will be as discussed and recorded in your salary structure. Please confirm your acceptance by signing a copy of this letter.

We look forward to working with you.`,
  },
  {
    id: 'appointment',
    label: 'Appointment letter',
    body: `Dear {{name}},

With reference to your application and the discussions we have had, we are pleased to appoint you as {{designation}} at {{company}} from {{joining}} (employee code {{code}}).

You will report to {{manager}}. Your employment is subject to the company's policies as updated from time to time.`,
  },
  {
    id: 'confirmation',
    label: 'Confirmation letter',
    body: `Dear {{name}},

We are pleased to confirm your services as {{designation}} at {{company}} with effect from {{confirmed}}, on successful completion of your probation.

Thank you for your contribution so far.`,
  },
  {
    id: 'experience',
    label: 'Experience / relieving letter',
    body: `TO WHOMSOEVER IT MAY CONCERN

This is to certify that {{name}} (employee code {{code}}) worked with {{company}} as {{designation}} from {{joining}} to {{lastDay}}.

During this period we found their conduct and work satisfactory. We wish them success in the future.`,
  },
] as const;
export type LetterId = (typeof LETTERS)[number]['id'];

const dash = '________';

/** Replace each {{key}}; a missing value becomes a blank to write in, never the word "null". */
export function fillLetter(body: string, values: Record<string, string | null | undefined>): string {
  return body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k]?.trim() || dash);
}
