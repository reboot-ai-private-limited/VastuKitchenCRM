import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { toEntity } from './mongoProposal.adapter.js';
import { ProposalModel } from './proposal.schema.js';

describe('mapping a stored proposal', () => {
  it('preserves FILES attachment fields cleanly without Mongoose internals', () => {
    const at = new Date('2026-11-20T10:00:00Z');
    const doc = new ProposalModel({
      number: 'VK-2026-0042',
      kind: 'FILES',
      leadId: new Types.ObjectId(),
      status: 'DRAFT',
      customer: { name: 'Asha Rao', phone: '9876500001', city: 'Kolkata', siteAddress: null },
      title: 'Design proposal',
      items: [],
      subtotal: 0,
      discount: 0,
      total: 0,
      quotedAmount: 450000,
      files: [
        {
          id: 'file-1',
          name: 'Kitchen 3D render',
          kind: 'IMAGE',
          publicId: 'vastu/proposals/p1/render',
          format: 'jpg',
          bytes: 123456,
          resourceType: 'image',
          byId: 'user-1',
          at,
        },
      ],
      notes: null,
      terms: 'Standard terms',
      templateKey: 'classic',
      template: null,
      validUntil: null,
      token: 'tok-1',
      createdById: new Types.ObjectId(),
    });
    const entity = toEntity(doc);
    expect(entity.files).toEqual([
      {
        id: 'file-1',
        name: 'Kitchen 3D render',
        kind: 'IMAGE',
        publicId: 'vastu/proposals/p1/render',
        format: 'jpg',
        bytes: 123456,
        resourceType: 'image',
        byId: 'user-1',
        at,
      },
    ]);
  });
});
