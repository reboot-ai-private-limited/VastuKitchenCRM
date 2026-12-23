import type { CubicleOptions, ProposalDto } from '@vastu/contracts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  emptyQuote,
  newRow,
  parseRupees,
  quoteFromProposal,
  quoteToBody,
  quoteTotals,
} from './quotation';

describe('quotation form', () => {
  it('totals match the server maths: discount first, then GST', () => {
    const f = {
      rows: [newRow({ title: 'Kitchen', quantity: '2', rate: '10000' }), newRow({ title: 'Hob', quantity: '1', rate: '5,000' })],
      discount: '1000',
      gst: 18,
    };
    const t = quoteTotals(f);
    assert.equal(t.subtotal, 25000);
    assert.equal(t.taxAmount, Math.round((24000 * 18) / 100));
    assert.equal(t.total, 24000 + 4320);
  });

  it('asks for an item, a quantity and a rate', () => {
    assert.deepEqual(quoteToBody(emptyQuote()), { ok: false, error: 'Add at least one item.' });
    const noRate = { ...emptyQuote(), rows: [newRow({ title: 'Sink' })] };
    assert.equal(quoteToBody(noRate).ok, false);
  });

  it('rejects a discount above the subtotal', () => {
    const f = { rows: [newRow({ title: 'Sink', rate: '100' })], discount: '500', gst: 0 };
    assert.deepEqual(quoteToBody(f), {
      ok: false,
      error: 'The discount cannot be more than the subtotal.',
    });
  });

  it('builds the API body with whole-rupee rates', () => {
    const f = { rows: [newRow({ title: ' Sink ', quantity: '3', unit: 'set', rate: '1200' })], discount: '', gst: 12 };
    const b = quoteToBody(f);
    assert.ok(b.ok);
    assert.deepEqual(b.items, [{ title: 'Sink', quantity: 3, unit: 'set', unitPrice: 1200 }]);
    assert.equal(b.gstPercent, 12);
  });

  it('parses typed rupees', () => {
    assert.deepEqual(parseRupees('4,50,000'), { ok: true, value: 450000 });
    assert.deepEqual(parseRupees(' '), { ok: true, value: null });
    assert.equal(parseRupees('12.5').ok, false);
  });

  it('keeps the text under a line when a draft is opened and saved again', () => {
    const q = quoteFromProposal({
      items: [{ title: 'SS cubicle', description: 'Board colour: BC-101.', quantity: 2, unit: 'nos', unitPrice: 16500 }],
      discount: 0,
      gstPercent: 18,
    } as unknown as ProposalDto);
    const body = quoteToBody(q);
    assert.equal(body.ok && body.items[0]!.description, 'Board colour: BC-101.');
  });

  it('words a cubicle line from its choices', () => {
    const options = {
      list: {
        adjustments: [{ id: 'less', label: 'One side less', amount: -2000, itemIds: ['ss'], mm: null }],
      },
      choices: [{ id: 'board', name: 'Board colour', always: true, options: [] }],
    } as unknown as CubicleOptions;
    const row = newRow({ title: 'SS cubicle', itemId: 'ss', panel: true, rate: '14500', mm: '18', extras: ['less'] });
    const body = quoteToBody({ rows: [row], discount: '', gst: 0 }, options);
    assert.equal(body.ok && body.items[0]!.title, 'SS cubicle, 18 mm board, One side less');
    assert.equal(body.ok && body.items[0]!.description, 'Board colour: Not selected.');
  });
});
