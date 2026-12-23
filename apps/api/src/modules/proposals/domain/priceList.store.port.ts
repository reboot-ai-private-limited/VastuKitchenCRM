import type { PriceListDto, QuoteColourInput } from '@vastu/contracts';

export interface PriceListStorePort {
  /** In the order they were made. */
  findAll(): Promise<PriceListDto[]>;
  /** Adds the ones whose id is not there yet. */
  insertMissing(lists: readonly PriceListDto[]): Promise<void>;
  save(list: PriceListDto): Promise<void>;
  colours(): Promise<QuoteColourInput[]>;
  saveColours(colours: QuoteColourInput[]): Promise<void>;
}
