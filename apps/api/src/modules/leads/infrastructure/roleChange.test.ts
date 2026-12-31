import { Types } from 'mongoose';
import { expect, it } from 'vitest';
import { afterTransfer } from './roleChange.js';

const employee = new Types.ObjectId();
const owner = new Types.ObjectId();
const other = new Types.ObjectId();
const member = (userId: Types.ObjectId, part: string) => ({
  userId, part, addedById: owner, addedAt: new Date(),
});
const lead = {
  assignedToId: owner,
  members: [member(employee, 'MEASUREMENT'), member(other, 'DESIGN'), member(employee, 'OTHER')],
  estimatorIds: [other],
  estimatorLeadId: other,
};

it('drops previous team assignments and never restores them on transfer back', () => {
  const changed = afterTransfer(lead, String(employee), 'WORKER')!;
  expect(changed).toEqual({ ...lead, members: [lead.members[1]] });
  expect(afterTransfer(changed, String(employee), 'MEASUREMENT')).toBeNull();
  expect(afterTransfer(lead, String(other), 'MEASUREMENT')?.members).toEqual(
    [lead.members[0], lead.members[2]],
  );
});

it('promotes a remaining estimator or clears the last estimator lead', () => {
  const changed = afterTransfer({
    ...lead, estimatorIds: [employee, other], estimatorLeadId: employee,
  }, String(employee), 'DESIGNER')!;
  expect(changed.estimatorLeadId).toEqual(other);
  expect(changed.estimatorIds).toEqual([other]);
  expect(afterTransfer(changed, String(other), 'WORKER')).toMatchObject({
    estimatorIds: [], estimatorLeadId: null,
  });
});

it('only keeps sales ownership for an eligible new owner role', () => {
  expect(afterTransfer(lead, String(owner), 'ADMIN')).toBeNull();
  expect(afterTransfer(lead, String(owner), 'WORKER')).toEqual({ ...lead, assignedToId: null });
});
