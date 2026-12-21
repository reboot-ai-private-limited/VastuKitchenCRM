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

  async nextForCustomer(leadId: string, slug: string): Promise<{ base: string; seq: number }> {
    const id = `prl-${leadId}`;
    if (!(await CounterModel.exists({ _id: id }))) {
      // Which customer of this name this is: the first has no suffix, the next are -1, -2 …
      const namesake = await CounterModel.findOneAndUpdate(
        { _id: `prn-${slug}` },
        { $inc: { seq: 1 } },
        { upsert: true, new: true },
      );
      const base = namesake.seq === 1 ? slug : `${slug}-${namesake.seq - 1}`;
      // `$setOnInsert`: of two first proposals made at once, one name wins for both.
      await CounterModel.updateOne({ _id: id }, { $setOnInsert: { base, seq: 0 } }, { upsert: true });
    }
    const doc = (await CounterModel.findOneAndUpdate({ _id: id }, { $inc: { seq: 1 } }, { new: true }))!;
    return { base: doc.base!, seq: doc.seq };
  }
}
