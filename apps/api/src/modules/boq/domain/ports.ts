import type { CatalogVariantDto, CreatePoBodyDto, CreateSoBodyDto, PurchaseOrderDto, RoleName, SalesOrderDto } from '@vastu/contracts';
import type { InventoryVariantStock } from '@/modules/inventory/inventory.public.js';
import type { BoqLineRecord, BoqOrdersRecord, ProjectBoq } from './boq.entity.js';

export interface BoqActor {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

export interface BoqRepositoryPort {
  get(projectId: string): Promise<ProjectBoq>;
  saveLines(projectId: string, lines: BoqLineRecord[], byId: string, at: Date): Promise<void>;
  /** Records the orders made from the BOQ, only if none were yet. False when someone got there first. */
  saveOrders(projectId: string, orders: BoqOrdersRecord): Promise<boolean>;
  clearOrders(projectId: string): Promise<void>;
  /** Projects whose BOQ has any of these products. */
  /** Does a BOQ that has no orders yet ask for cut lengths of these sizes? */
  plansCut(variantIds: string[]): Promise<boolean>;
  projectsWith(variantIds: string[]): Promise<string[]>;
}

export interface BoqProjectsPort {
  /** Throws when the actor is not on the project (an Admin always is). Returns whether they are a member. */
  access(actor: BoqActor, projectId: string): Promise<{ name: string; customerId: string; isMember: boolean }>;
}

export interface BoqTodosPort {
  /** The BOQ to-do of the project; done means locked. Null when its list has none. */
  boqTodo(projectId: string): Promise<{ id: string; completed: boolean } | null>;
}

export interface BoqCustomersPort {
  customer(actor: BoqActor, customerId: string): Promise<{ id: string; name: string; phone: string | null }>;
}

export interface BoqInventoryPort {
  stocks(variantIds: string[]): Promise<InventoryVariantStock[]>;
  search(search: string | undefined, limit: number): Promise<CatalogVariantDto[]>;
  nearestSize?(variantId: string, length: number, width?: number | null): Promise<{ variantId: string; barLength: number; barWidth?: number | null } | null>;
  planCutLengths?(lines: { variantId: string; length: number; width?: number | null; count: number }[]): Promise<{ bars: number; fromPieces: number }[]>;
  createSalesQuotation(actor: BoqActor, body: CreateSoBodyDto): Promise<SalesOrderDto>;
  createPurchaseQuotation(actor: BoqActor, body: CreatePoBodyDto): Promise<PurchaseOrderDto>;
  salesOrder(id: string): Promise<SalesOrderDto | null>;
  purchaseOrder(id: string): Promise<PurchaseOrderDto | null>;
}
