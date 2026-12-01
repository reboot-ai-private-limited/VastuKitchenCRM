/**
 * Leaving: gratuity and notice-period shortfall. Pure date and money maths.
 *
 * Gratuity (Payment of Gratuity Act): 15 days' wages for each completed year of service, wages
 * being the last monthly Basic + DA ÷ 26. Due after 5 years of continuous service — 4 years and
 * 240 days counts as 5. A part year of more than 6 months counts as a full year. Capped (₹20 lakh
 * today; a setting, since it changes).
 */

/** Whole years and remaining days between two dates (inclusive of the last day). */
export function serviceLength(joined: string, lastDay: string): { years: number; days: number } {
  const [jy, jm, jd] = joined.split('-').map(Number) as [number, number, number];
  const end = new Date(`${lastDay}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1); // service includes the last working day
  let years = end.getUTCFullYear() - jy;
  const anniversary = (y: number) => new Date(Date.UTC(y, jm - 1, jd));
  if (anniversary(jy + years) > end) years--;
  const days = Math.round((end.getTime() - anniversary(jy + years).getTime()) / 86_400_000);
  return { years: Math.max(0, years), days: Math.max(0, days) };
}

export interface GratuityResult {
  eligible: boolean;
  /** Years paid for (after rounding a part year over 6 months up). */
  years: number;
  /** Rupees. */
  amount: number;
  explain: string;
}

export function gratuity(joined: string, lastDay: string, monthlyWages: number, cap: number): GratuityResult {
  const s = serviceLength(joined, lastDay);
  const eligible = s.years >= 5 || (s.years === 4 && s.days >= 240);
  const years = s.years + (s.days > 182 ? 1 : 0);
  const service = `${s.years} years ${s.days} days of service`;
  if (!eligible) return { eligible: false, years, amount: 0, explain: `${service}: under the 5 years for gratuity` };
  const raw = (15 / 26) * monthlyWages * years;
  const amount = Math.min(cap, Math.round(raw));
  return {
    eligible: true,
    years,
    amount,
    explain: `15 ÷ 26 × wages ₹${monthlyWages.toLocaleString('en-IN')} × ${years} years (${service})${raw > cap ? `, capped at ₹${cap.toLocaleString('en-IN')}` : ''}`,
  };
}

/** Notice days served (from the resignation to the last working day, both counted) and the shortfall. */
export function noticeShortfall(resignedOn: string, lastDay: string, requiredDays: number, waived: boolean): { served: number; short: number } {
  const served = Math.max(0, Math.round((Date.parse(`${lastDay}T00:00:00Z`) - Date.parse(`${resignedOn}T00:00:00Z`)) / 86_400_000) + 1);
  return { served, short: waived ? 0 : Math.max(0, requiredDays - served) };
}
