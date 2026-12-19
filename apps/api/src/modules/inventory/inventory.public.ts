import type { ListMastersQueryDto, MasterDto, PaginatedDto } from '@vastu/contracts';

/** The only thing another module may import from `inventory/`. */
export interface InventoryPublicContract {
  /** GST slabs, for every GST dropdown (quotation builder, purchase, sales). */
  listMasters(query: ListMastersQueryDto): Promise<PaginatedDto<MasterDto>>;
}
