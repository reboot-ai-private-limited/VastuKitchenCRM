/** What the orders need to know about projects (wired to the projects module). */
export interface ProjectLookup {
  names(ids: string[]): Promise<Array<{ id: string; name: string }>>;
  find(id: string): Promise<{ customerId: string } | null>;
  /** Of these projects, the ones whose payment is not cleared yet. */
  uncleared?(ids: string[]): Promise<string[]>;
  /** The Dispatch step, while goods are not yet due to leave; null otherwise. */
  dispatchPending?(projectId: string): Promise<{ todoId: string; title: string } | null>;
  /** May this person open the project? */
  canSee?(actor: { id: string; role: string }, projectId: string): Promise<boolean>;
  /** Something went out early: the Dispatch history and the Admins hear of it. */
  wentEarly?(actor: { id: string; role: string }, projectId: string, what: { number: string; reason: string }): Promise<void>;
}

export async function namesOf(projects: ProjectLookup | undefined, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!projects || wanted.length === 0) return new Map();
  return new Map((await projects.names(wanted)).map((p) => [p.id, p.name]));
}
