/** The only thing another module may import from `boq/`. */
export interface BoqPublicContract {
  /** How many products the project's BOQ has. */
  lineCount(projectId: string): Promise<number>;
}
