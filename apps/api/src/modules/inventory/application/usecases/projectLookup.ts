/** What the orders need to know about projects (wired to the projects module). */
export interface ProjectLookup {
  names(ids: string[]): Promise<Array<{ id: string; name: string }>>;
  find(id: string): Promise<{ customerId: string } | null>;
  /** Of these projects, the ones whose payment is not cleared yet. */
  uncleared?(ids: string[]): Promise<string[]>;
}

export async function namesOf(projects: ProjectLookup | undefined, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!projects || wanted.length === 0) return new Map();
  return new Map((await projects.names(wanted)).map((p) => [p.id, p.name]));
}
