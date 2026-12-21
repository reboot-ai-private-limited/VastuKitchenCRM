/** The only thing another module may import from `boq/`. */
export interface BoqPublicContract {
  /** How many products the project's BOQ has. */
  lineCount(projectId: string): Promise<number>;
  /** Is every product of the project ready for it? Null when it has no BOQ to judge by. */
  materialReady(projectId: string): Promise<boolean | null>;
  /** Stock moved for these products: the projects that need them look again. */
  onStockMoved(variantIds: string[]): Promise<void>;
  /** The BOQ's products and the sales order made from it. For the gate pass; no access check. */
  lines(projectId: string): Promise<{
    lines: Array<{ variantId: string; label: string; unit: string | null; quantity: number }>;
    salesOrderId: string | null;
  }>;
}
