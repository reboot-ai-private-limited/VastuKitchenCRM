import {
  DEFAULT_PRICE_LISTS,
  DEFAULT_QUOTE_CHOICES,
  type PriceListDto,
  type QuoteChoiceDto,
  type QuoteChoiceInput,
  type SavePriceListBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, quoteColoursFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { PriceListStorePort } from '../../domain/priceList.store.port.js';

/** The cubicle price lists and line choices. Who may call what is decided by the routes. */
export class PriceListUseCases {
  constructor(
    private readonly store: PriceListStorePort,
    private readonly storage: StoragePort,
    private readonly newId: () => string,
  ) {}

  async list(): Promise<PriceListDto[]> {
    const saved = await this.store.findAll();
    if (saved.length > 0) return saved;
    await this.store.insertMissing(DEFAULT_PRICE_LISTS);
    return this.store.findAll();
  }

  async create(input: SavePriceListBodyDto): Promise<PriceListDto> {
    const all = await this.list();
    this.assertFreeMarket(all, input);
    const made = { ...input, id: this.newId() };
    await this.store.save(made);
    return made;
  }

  async update(id: string, input: SavePriceListBodyDto): Promise<PriceListDto> {
    const all = await this.list();
    if (!all.some((l) => l.id === id)) throw AppError.notFound('Price list not found.');
    this.assertFreeMarket(all, input, id);
    const saved = { ...input, id };
    await this.store.save(saved);
    return saved;
  }

  async choices(): Promise<QuoteChoiceDto[]> {
    const saved = await this.store.choices();
    return (saved ?? DEFAULT_QUOTE_CHOICES).map((c) => this.withUrls(c));
  }

  async saveChoices(choices: QuoteChoiceInput[]): Promise<QuoteChoiceDto[]> {
    const folder = quoteColoursFolder(this.storage.rootFolder);
    const foreign = choices.some((c) =>
      c.options.some((o) => o.publicId !== null && !isInFolder(o.publicId, folder)),
    );
    if (foreign) throw AppError.badRequest('Upload the picture again.');
    await this.store.saveChoices(choices);
    return choices.map((c) => this.withUrls(c));
  }

  signPictureUpload(): UploadTicketDto {
    return this.storage.signImageUpload(quoteColoursFolder(this.storage.rootFolder));
  }

  private withUrls(c: QuoteChoiceInput): QuoteChoiceDto {
    return {
      ...c,
      options: c.options.map((o) => ({
        ...o,
        imageUrl: o.publicId ? this.storage.imageUrls(o.publicId).thumbUrl : null,
      })),
    };
  }

  /** Two lists for one country and segment would leave the quotation guessing. */
  private assertFreeMarket(all: PriceListDto[], input: SavePriceListBodyDto, id?: string): void {
    if (input.archived) return;
    const taken = all.find(
      (l) =>
        l.id !== id &&
        !l.archived &&
        l.country === input.country &&
        (l.segment ?? '').toLowerCase() === (input.segment ?? '').toLowerCase(),
    );
    if (taken) throw AppError.conflict(`"${taken.name}" already covers that country and type.`);
  }
}
