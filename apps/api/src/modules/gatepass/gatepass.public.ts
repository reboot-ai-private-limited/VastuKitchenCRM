/** The only thing another module may import from `gatepass/`. */
export interface GatePassPublicContract {
  /** Passes made in `[from, to)` and not cancelled, per the person who made them. */
  madeCounts(from: Date, to: Date): Promise<Array<{ userId: string; passes: number }>>;
}
