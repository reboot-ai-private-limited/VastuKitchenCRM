import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyQuote, newRow, parseRupees, quoteToBody, quoteTotals } from './quotation';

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
});
