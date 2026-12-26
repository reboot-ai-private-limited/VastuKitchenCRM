import type {
  CatalogVariantDto,
  CreatePoBodyDto,
  CreateSoBodyDto,
  ListMastersQueryDto,
  MasterDto,
  PaginatedDto,
  PurchaseOrderDto,
  SalesOrderDto,
} from '@vastu/contracts';

/** What the BOQ needs to know about a product variant right now. */
export interface InventoryVariantStock {
  variantId: string;
  productId: string;
  code: string;
  label: string;
  unit: string | null;
  archived: boolean;
  onHand: number;
  reserved: number;
  /** On hand minus reserved. */
  free: number;
  /** Confirmed purchase orders not yet received. */
  incoming: number;
  /** The product's preferred vendor. */
  vendorId: string | null;
  vendorName: string | null;
  salePrice: number | null;
  costPrice: number | null;
  /** Feet of one bar, when the product can be cut. */
  barLength?: number | null;
  barWidth?: number | null;
}

/** The only thing another module may import from `inventory/`. */
export interface InventoryPublicContract {
  /** The smallest size of this product that the piece can be cut from. */
  nearestSize(variantId: string, length: number, width?: number | null): Promise<{ variantId: string; barLength: number; barWidth: number | null } | null>;
  /** For each request in turn: what leftovers cover and how many full bars are needed. Leftovers are not shared twice. */
  planCutLengths(lines: { variantId: string; length: number; width?: number | null; count: number }[]): Promise<{ bars: number; fromPieces: number }[]>;
  /** GST slabs, for every GST dropdown (quotation builder, purchase, sales). */
  listMasters(query: ListMastersQueryDto): Promise<PaginatedDto<MasterDto>>;
  /** Stock and prices of these variants, in the order asked (missing ones are left out). */
  variantStocks(variantIds: string[]): Promise<InventoryVariantStock[]>;
  /** Search the catalog by name or code, for a product picker. */
  searchVariants(search: string | undefined, limit: number): Promise<CatalogVariantDto[]>;
  /** Make a sales quotation. Nothing is promised until it is confirmed. */
  createSalesQuotation(actor: { id: string; role: string }, body: CreateSoBodyDto): Promise<SalesOrderDto>;
  /** Make a purchase quotation (RFQ). Nothing is expected until it is confirmed. */
  createPurchaseQuotation(actor: { id: string; role: string }, body: CreatePoBodyDto): Promise<PurchaseOrderDto>;
  getSalesOrder(id: string): Promise<SalesOrderDto>;
  getPurchaseOrder(id: string): Promise<PurchaseOrderDto>;
}
