import mongoose, { Schema, type Model } from 'mongoose';
import type { PriceListDto, QuoteColourInput } from '@vastu/contracts';
import type { PriceListStorePort } from '../domain/priceList.store.port.js';

/** One document per price list, plus one (`colours`) holding the colour library. */
interface PriceDoc {
  _id: string;
  list?: PriceListDto;
  colours?: QuoteColourInput[];
  createdAt: Date;
}

const schema = new Schema<PriceDoc>(
  {
    _id: { type: String },
    list: { type: Schema.Types.Mixed },
    colours: { type: [Schema.Types.Mixed], default: undefined },
  },
  { timestamps: true, collection: 'price_lists' },
);

const PriceModel: Model<PriceDoc> =
  (mongoose.models['PriceList'] as Model<PriceDoc>) ??
  mongoose.model<PriceDoc>('PriceList', schema);

const COLOURS = 'colours';

export class MongoPriceListStore implements PriceListStorePort {
  async findAll(): Promise<PriceListDto[]> {
    const docs = await PriceModel.find({ _id: { $ne: COLOURS } })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    return docs.flatMap((d) => (d.list ? [d.list] : []));
  }

  async insertMissing(lists: readonly PriceListDto[]): Promise<void> {
    if (lists.length === 0) return;
    await PriceModel.bulkWrite(
      lists.map((list) => ({
        updateOne: {
          filter: { _id: list.id },
          update: { $setOnInsert: { list } },
          upsert: true,
        },
      })),
    );
  }

  async save(list: PriceListDto): Promise<void> {
    await PriceModel.updateOne({ _id: list.id }, { $set: { list } }, { upsert: true });
  }

  async colours(): Promise<QuoteColourInput[]> {
    return (await PriceModel.findById(COLOURS).lean())?.colours ?? [];
  }

  async saveColours(colours: QuoteColourInput[]): Promise<void> {
    await PriceModel.updateOne({ _id: COLOURS }, { $set: { colours } }, { upsert: true });
  }
}
