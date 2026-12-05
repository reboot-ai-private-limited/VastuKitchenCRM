import type { ProposalKind } from '@vastu/contracts';
import type { NumberSequencePort } from '../domain/numberSequence.port.js';
import { CounterModel } from './counter.schema.js';

/** One atomic `$inc` per call, so two simultaneous proposals can never share a number. */
export class MongoNumberSequence implements NumberSequencePort {
  async next(year: number, kind: ProposalKind): Promise<number> {
    // `proposal-<year>` was the old shared counter; each kind now has its own, starting at 1.
    const doc = await CounterModel.findOneAndUpdate(
      { _id: `${kind === 'FILES' ? 'pr' : 'br'}-${year}` },
      { $inc: { seq: 1 } },
      { upsert: true, new: true },
    );
    return doc.seq;
  }
}
