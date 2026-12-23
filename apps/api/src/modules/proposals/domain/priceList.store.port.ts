import type { PriceListDto, QuoteChoiceInput } from '@vastu/contracts';

export interface PriceListStorePort {
  /** In the order they were made. */
  findAll(): Promise<PriceListDto[]>;
  /** Adds the ones whose id is not there yet. */
  insertMissing(lists: readonly PriceListDto[]): Promise<void>;
  save(list: PriceListDto): Promise<void>;
  /** Null until the Admin first saves them. */
  choices(): Promise<QuoteChoiceInput[] | null>;
  saveChoices(choices: QuoteChoiceInput[]): Promise<void>;
}
