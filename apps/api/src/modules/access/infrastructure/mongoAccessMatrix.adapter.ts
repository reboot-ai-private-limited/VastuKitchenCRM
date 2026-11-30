import type { AccessMatrixStorePort, StoredMatrix } from '../application/access.usecases.js';
import { AccessMatrixModel } from './accessMatrix.schema.js';

export class MongoAccessMatrixStore implements AccessMatrixStorePort {
  async load(): Promise<StoredMatrix | null> {
    const doc = await AccessMatrixModel.findOne({ key: 'matrix' }).lean();
    return doc
      ? { matrix: doc.matrix, updatedById: doc.updatedById, updatedAt: doc.updatedAt }
      : null;
  }

  async save(value: StoredMatrix): Promise<void> {
    await AccessMatrixModel.updateOne(
      { key: 'matrix' },
      { $set: { ...value, key: 'matrix' } },
      { upsert: true },
    );
  }
}
