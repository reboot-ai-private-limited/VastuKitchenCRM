import { describe, expect, it } from 'vitest';
import { proposalChip } from './proposals';

describe('proposalChip', () => {
  it('derives Draft, Sent, Seen', () => {
    expect(proposalChip({ status: 'DRAFT', firstSeenAt: null }).label).toBe('Draft');
    expect(proposalChip({ status: 'SENT', firstSeenAt: null }).label).toBe('Sent');
    expect(proposalChip({ status: 'SENT', firstSeenAt: '2026-01-01T00:00:00Z' }).label).toBe(
      'Seen',
    );
  });
});
