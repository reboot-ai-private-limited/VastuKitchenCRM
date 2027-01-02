import { todayIn } from '@/shared/time/businessDate.js';

/** Render instants once, before the model sees them. Ledger clock strings are already local. */
export function reportTime(timeZone: string) {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  function local(value: string | null) {
    if (!value) return null;
    const instant = new Date(value);
    if (!Number.isFinite(instant.getTime())) return null;
    return `${todayIn(timeZone, instant)} ${clock.format(instant).replace(/\s+/g, ' ')}`;
  }

  function attendance<T extends { inAt: string | null; outAt: string | null }>(row: T) {
    const { inAt, outAt, ...rest } = row;
    const elapsed = inAt && outAt ? Date.parse(outAt) - Date.parse(inAt) : NaN;
    return {
      ...rest,
      checkInLocal: local(inAt),
      checkOutLocal: local(outAt),
      attendanceSpanMinutes: elapsed >= 0 ? Math.floor(elapsed / 60_000) : null,
    };
  }
  return { local, attendance };
}
