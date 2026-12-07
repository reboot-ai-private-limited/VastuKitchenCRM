/** Calendar arithmetic on plain `YYYY-MM` strings (UTC, so no timezone can shift a day). */
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const parts = (month: string): [number, number] => {
  const [y, m] = month.split('-').map(Number);
  return [y!, m! - 1];
};

export const shiftMonth = (month: string, by: number): string => {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m + by, 1)).toISOString().slice(0, 7);
};

export const monthTitle = (month: string): string => {
  const [y, m] = parts(month);
  return `${MONTHS[m]} ${y}`;
};

/** Weeks starting Monday; `null` pads the days outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = parts(month);
  const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
