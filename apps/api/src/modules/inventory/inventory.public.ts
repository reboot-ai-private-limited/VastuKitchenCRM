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
}

/** The only thing another module may import from `inventory/`. */
export interface InventoryPublicContract {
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
  /** Delivers what is set aside on the order, up to these quantities. Says what could not be. */
  shipReserved(
    actor: { id: string; role: string },
    soId: string,
    wanted: { variantId: string; quantity: number }[],
    ref: string,
  ): Promise<{ deliveries: string[]; short: { variantId: string; quantity: number }[] }>;
  getPurchaseOrder(id: string): Promise<PurchaseOrderDto>;
}
