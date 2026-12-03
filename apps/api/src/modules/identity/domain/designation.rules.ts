/**
 * The role most of a designation's people hold, or null when nobody holds it or the top two tie
 * (a person has to choose). Used to fill in designations made before they carried a role.
 */
export function majorityRole<R extends string>(roles: readonly R[]): R | null {
  const counts = new Map<R, number>();
  for (const r of roles) counts.set(r, (counts.get(r) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return null;
  if (ranked.length > 1 && ranked[0]![1] === ranked[1]![1]) return null;
  return ranked[0]![0];
}
