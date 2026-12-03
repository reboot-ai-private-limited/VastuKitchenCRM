import type { EmployeeCodeConfigDto } from '@vastu/contracts';

/** "VK" and 7 → "VK007". */
export const formatEmployeeCode = (c: EmployeeCodeConfigDto, n: number): string =>
  `${c.prefix}${String(n).padStart(c.width, '0')}`;

/**
 * The next free code: one past the highest number used with this prefix. Codes with another
 * prefix, or text after the number, are ignored; a gap is never refilled (a leaver's number stays theirs).
 */
export function nextEmployeeCode(config: EmployeeCodeConfigDto, used: ReadonlyArray<string | null | undefined>): string {
  const re = new RegExp(`^${config.prefix}(\\d+)$`, 'i');
  let top = 0;
  for (const code of used) {
    const m = code ? re.exec(code.trim()) : null;
    if (m) top = Math.max(top, Number(m[1]));
  }
  return formatEmployeeCode(config, top + 1);
}
