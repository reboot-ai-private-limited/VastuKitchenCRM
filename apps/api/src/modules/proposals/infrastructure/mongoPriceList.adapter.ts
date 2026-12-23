import mongoose, { Schema, type Model } from 'mongoose';
import type { PriceListDto, QuoteChoiceInput } from '@vastu/contracts';
import type { PriceListStorePort } from '../domain/priceList.store.port.js';

/** One document per price list, plus one (`choices`) holding the line choices. */
interface PriceDoc {
  _id: string;
  list?: PriceListDto;
  choices?: QuoteChoiceInput[];
  createdAt: Date;
}

const schema = new Schema<PriceDoc>(
  {
    _id: { type: String },
    list: { type: Schema.Types.Mixed },
    choices: { type: [Schema.Types.Mixed], default: undefined },
  },
  { timestamps: true, collection: 'price_lists' },
);

const PriceModel: Model<PriceDoc> =
  (mongoose.models['PriceList'] as Model<PriceDoc>) ??
  mongoose.model<PriceDoc>('PriceList', schema);

const CHOICES = 'choices';

export class MongoPriceListStore implements PriceListStorePort {
  async findAll(): Promise<PriceListDto[]> {
    const docs = await PriceModel.find({ _id: { $ne: CHOICES } })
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

  async choices(): Promise<QuoteChoiceInput[] | null> {
    return (await PriceModel.findById(CHOICES).lean())?.choices ?? null;
  }

  async saveChoices(choices: QuoteChoiceInput[]): Promise<void> {
    await PriceModel.updateOne({ _id: CHOICES }, { $set: { choices } }, { upsert: true });
  }
}
