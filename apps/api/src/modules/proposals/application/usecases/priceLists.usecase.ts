import {
  DEFAULT_PRICE_LISTS,
  type PriceListDto,
  type QuoteColourDto,
  type QuoteColourInput,
  type SavePriceListBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, quoteColoursFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { PriceListStorePort } from '../../domain/priceList.store.port.js';

/** The cubicle price lists and colour library. Who may call what is decided by the routes. */
export class PriceListUseCases {
  constructor(
    private readonly store: PriceListStorePort,
    private readonly storage: StoragePort,
    private readonly newId: () => string,
    /** The common cubicle terms, as the Admin has them now. */
    private readonly commonTerms: () => Promise<string> = async () => '',
  ) {}

  terms(): Promise<string> {
    return this.commonTerms();
  }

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

  async colours(): Promise<QuoteColourDto[]> {
    return (await this.store.colours()).map((c) => this.withUrl(c));
  }

  async saveColours(colours: QuoteColourInput[]): Promise<QuoteColourDto[]> {
    const folder = quoteColoursFolder(this.storage.rootFolder);
    if (colours.some((c) => c.publicId !== null && !isInFolder(c.publicId, folder)))
      throw AppError.badRequest('Upload the colour picture again.');
    await this.store.saveColours(colours);
    return colours.map((c) => this.withUrl(c));
  }

  signColourUpload(): UploadTicketDto {
    return this.storage.signImageUpload(quoteColoursFolder(this.storage.rootFolder));
  }

  private withUrl(c: QuoteColourInput): QuoteColourDto {
    return { ...c, imageUrl: c.publicId ? this.storage.imageUrls(c.publicId).thumbUrl : null };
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
