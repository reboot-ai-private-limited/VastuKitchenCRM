/** The only thing another module may import from `gatepass/`. */
export interface GatePassPublicContract {
  /** Has anything left the factory for this project? */
  hasGoneOut(projectId: string): Promise<boolean>;
}
