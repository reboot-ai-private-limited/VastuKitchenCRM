import mongoose, { Schema, type Model } from 'mongoose';
import type { CountryDto, UpdateCountryBodyDto } from '@vastu/contracts';
import type { CountryRepositoryPort } from '../domain/country.js';

const schema = new Schema<CountryDto>(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    dial: { type: String, required: true },
    digits: { type: Number, required: true },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const CountryModel: Model<CountryDto> =
  (mongoose.models['Country'] as Model<CountryDto>) ??
  mongoose.model<CountryDto>('Country', schema);

export class MongoCountryRepository implements CountryRepositoryPort {
  async findAll(): Promise<CountryDto[]> {
    const docs = await CountryModel.find({}).sort({ _id: 1 });
    return docs.map(({ code, name, dial, digits, archived }) => ({
      code,
      name,
      dial,
      digits,
      archived,
    }));
  }

  async insertMissing(countries: CountryDto[]): Promise<void> {
    for (const c of countries) {
      await CountryModel.updateOne({ code: c.code }, { $setOnInsert: c }, { upsert: true });
    }
  }

  async update(code: string, patch: UpdateCountryBodyDto): Promise<boolean> {
    return (await CountryModel.updateOne({ code }, { $set: patch })).matchedCount === 1;
  }
}
