import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  addMonths,
  businessDate,
  formatBytes,
  formatDate,
  formatINR,
  formatINRShort,
  formatPhone,
  formatTime,
  initials,
  timeAgo,
} from './format';

describe('mobile format helpers', () => {
  it('formats INR with Indian grouping and short suffixes', () => {
    assert.equal(formatINR(1250000), '₹12,50,000');
    assert.equal(formatINR(-45000), '-₹45,000');
    assert.equal(formatINRShort(15_000_000), '₹1.5 Cr');
    assert.equal(formatINRShort(900_000), '₹9 L');
    assert.equal(formatINRShort(45_000), '₹45,000');
  });

  it('computes IST business dates and times independently of device timezone', () => {
    // 2026-11-12T19:00:00Z is 2026-11-13 00:30 IST
    assert.equal(businessDate('2026-11-12T19:00:00.000Z'), '2026-11-13');
    assert.equal(formatDate('2026-11-12T19:00:00.000Z'), '13 Nov 2026');
    assert.equal(formatTime('2026-11-12T19:00:00.000Z'), '12:30 AM');
    assert.equal(addDays('2026-11-30', 1), '2026-12-01');
    assert.equal(addMonths('2026-12', 1), '2027-01');
  });

  it('formats relative time, initials, phones, and file sizes', () => {
    const now = Date.parse('2026-11-12T12:00:00.000Z');
    assert.equal(timeAgo('2026-11-12T11:59:45.000Z', now), 'just now');
    assert.equal(timeAgo('2026-11-12T11:50:00.000Z', now), '10 min ago');
    assert.equal(timeAgo('2026-11-12T09:00:00.000Z', now), '3 h ago');
    assert.equal(initials('Anita Sen'), 'AS');
    assert.equal(initials(''), '?');
    assert.equal(formatPhone('9876543210'), '+91 98765 43210');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(245_760), '240 KB');
    assert.equal(formatBytes(3_355_443), '3.2 MB');
  });
});
