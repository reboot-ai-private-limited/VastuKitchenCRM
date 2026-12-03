/** One row of the Roles list: who works as it, and through which designations. */
export function rolesOverview(
  roles: readonly string[],
  designations: Array<{ name: string; role: string | null; people: number; active: boolean }>,
): Array<{ role: string; people: number; designations: string[] }> {
  return roles.map((role) => {
    const mine = designations.filter((d) => d.role === role);
    return {
      role,
      people: mine.reduce((n, d) => n + d.people, 0),
      designations: mine.filter((d) => d.active || d.people > 0).map((d) => d.name),
    };
  });
}
