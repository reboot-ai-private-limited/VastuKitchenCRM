/** One change to a project's value: "₹40,000 added on 9 Dec". Negative for a reduction. */
export interface ValueEntry {
  id: string;
  projectId: string;
  amount: number;
  /** `YYYY-MM-DD`. */
  on: string;
  note: string | null;
  byId: string;
  at: Date;
}

export interface ValueEntryRepositoryPort {
  add(entry: Omit<ValueEntry, 'id'>): Promise<void>;
  /** Oldest first. */
  list(projectId: string): Promise<ValueEntry[]>;
}
