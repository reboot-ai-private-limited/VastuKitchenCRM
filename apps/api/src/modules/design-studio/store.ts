import type { AiDesignChoicesDto, SaveAiDesignBodyDto } from '@vastu/contracts';
import { AiDesignModel, AiDesignRunModel } from './schema.js';

export interface SavedDesign {
  id: string;
  leadId: string;
  publicId: string;
  choices: AiDesignChoicesDto;
  createdById: string;
  createdAt: Date;
}

export type NewDesign = Omit<SaveAiDesignBodyDto, 'image'> & {
  leadId: string;
  publicId: string;
  createdById: string;
};

export interface DesignStore {
  add(d: NewDesign): Promise<SavedDesign>;
  list(leadId: string): Promise<SavedDesign[]>;
  find(leadId: string, id: string): Promise<SavedDesign | null>;
  remove(id: string): Promise<void>;
  addRun(r: { leadId: string; userId: string; model: string; images: number }): Promise<string>;
  setRunImages(id: string, images: number): Promise<void>;
  removeRun(id: string): Promise<void>;
  imagesSince(since: Date): Promise<number>;
}

const toDesign = (d: {
  _id: unknown;
  leadId: unknown;
  publicId: string;
  choices: unknown;
  createdById: unknown;
  createdAt: Date;
}): SavedDesign => ({
  id: String(d._id),
  leadId: String(d.leadId),
  publicId: d.publicId,
  choices: d.choices as AiDesignChoicesDto,
  createdById: String(d.createdById),
  createdAt: d.createdAt,
});

export class MongoDesignStore implements DesignStore {
  async add(d: NewDesign) {
    return toDesign((await AiDesignModel.create(d)).toObject());
  }
  async list(leadId: string) {
    return (await AiDesignModel.find({ leadId }).sort({ createdAt: -1 }).limit(100).lean()).map(toDesign);
  }
  async find(leadId: string, id: string) {
    const d = await AiDesignModel.findOne({ _id: id, leadId }).lean();
    return d ? toDesign(d) : null;
  }
  async remove(id: string) {
    await AiDesignModel.deleteOne({ _id: id });
  }
  async addRun(r: { leadId: string; userId: string; model: string; images: number }) {
    return String((await AiDesignRunModel.create(r))._id);
  }
  async setRunImages(id: string, images: number) {
    await AiDesignRunModel.updateOne({ _id: id }, { images });
  }
  async removeRun(id: string) {
    await AiDesignRunModel.deleteOne({ _id: id });
  }
  async imagesSince(since: Date) {
    const [row] = await AiDesignRunModel.aggregate<{ total: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: null, total: { $sum: '$images' } } },
    ]);
    return row?.total ?? 0;
  }
}
