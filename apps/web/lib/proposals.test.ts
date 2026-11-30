import { describe, expect, it } from 'vitest';
import {
  buildBody,
  computeTotals,
  emptyForm,
  proposalChip,
} from './proposals';

describe('computeTotals', () => {
  it('rounds each line like the API and subtracts the discount', () => {
    const t = computeTotals(
      [
        { quantity: 2.5, unitPrice: 1001 },
        { quantity: 1, unitPrice: 500 },
      ],
      100,
    );
    expect(t.lines).toEqual([2503, 500]);
    expect(t.subtotal).toBe(3003);
    expect(t.total).toBe(2903);
  });
});

describe('proposalChip', () => {
  it('derives Draft, Sent, Seen', () => {
    expect(proposalChip({ status: 'DRAFT', firstSeenAt: null }).label).toBe('Draft');
    expect(proposalChip({ status: 'SENT', firstSeenAt: null }).label).toBe('Sent');
    expect(proposalChip({ status: 'SENT', firstSeenAt: '2026-01-01T00:00:00Z' }).label).toBe(
      'Seen',
    );
  });
});

describe('buildBody (brochures carry no pricing)', () => {
  it('a brochure has a title and template, never items or a discount', () => {
    const r = buildBody({ ...emptyForm(), title: 'Our kitchens' }, 'lead1');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.create).toMatchObject({ kind: 'BROCHURE', title: 'Our kitchens', items: [] });
      expect(r.update).not.toHaveProperty('items');
      expect(r.update).not.toHaveProperty('discount');
    }
  });
  it('needs a title', () => {
    const r = buildBody({ ...emptyForm(), title: ' ' }, 'lead1');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors['title']).toBeDefined();
  });
});
