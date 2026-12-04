import type { StockUnit } from '@vastu/contracts';

export interface CatalogEntry {
  id: string;
  name: string;
  unit: StockUnit;
  rate: number | null;
}

/** The only thing another module may import from `stocks/`: a read-only product search. */
export interface StocksPublicContract {
  searchCatalog(search: string | undefined, limit: number): Promise<CatalogEntry[]>;
}
