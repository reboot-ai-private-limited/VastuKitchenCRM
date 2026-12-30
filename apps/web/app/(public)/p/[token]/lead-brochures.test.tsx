import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import {
  brochureEngagement,
  leadProposalPages,
  sentBrochure,
  staffPreviewHash,
  type ProposalDto,
  type LeadActivityDto,
} from '@vastu/contracts';
import { api } from '@/lib/api/client';
import { SeenPing, BrochureTime } from './seen-ping';

vi.mock('@/lib/api/client', () => ({ api: vi.fn().mockResolvedValue({}) }));
const p = {
  kind: 'BROCHURE',
  status: 'SENT',
  number: 'B2',
  seenCount: 2,
  activeSeconds: 155,
  lastSeenAt: 'yesterday',
} as ProposalDto;
const event: LeadActivityDto = {
  id: 'sent',
  by: null,
  at: '2026-12-30T00:00:00Z',
  type: 'PROPOSAL_SENT',
  data: { kind: 'BROCHURE', number: 'B2' },
};

test('matches only the sent brochure, including older pages', async () => {
  const result = await leadProposalPages(async (page) => ({
    page,
    pageSize: 1,
    total: 2,
    totalPages: 2,
    items: [page === 1 ? { ...p, number: 'B1' } : p],
  }));
  expect(sentBrochure(event, result.items)).toBe(p);
  expect(
    sentBrochure({ ...event, data: { kind: 'FILES', number: 'B2' } }, result.items),
  ).toBeUndefined();
  expect(sentBrochure(event, [{ ...p, status: 'DRAFT' }])).toBeUndefined();
});
test('distinguishes missing time from an unopened link', () => {
  expect(brochureEngagement(p, (x) => x)).toBe(
    'Opened 2 times · Estimated active time 2m 35s · Last opened yesterday',
  );
  expect(brochureEngagement({ ...p, seenCount: 0 }, (x) => x)).toBe('Not opened yet');
  expect(brochureEngagement({ ...p, activeSeconds: undefined }, (x) => x)).not.toContain(
    'active time',
  );
});
test('staff preview skips both reporting effects without marking the tab seen', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const interval = vi.spyOn(window, 'setInterval');
  try {
    window.location.hash = staffPreviewHash;
    act(() =>
      root.render([
        createElement(SeenPing, { key: 'seen', token: 'demo' }),
        createElement(BrochureTime, { key: 'time', token: 'demo' }),
      ]),
    );
    expect(api).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('seen:demo')).toBeNull();
    window.location.hash = '';
    act(() => root.render(createElement(SeenPing, { token: 'demo' })));
    expect(api).toHaveBeenCalledWith('/public/proposals/demo/seen', expect.anything());
  } finally {
    act(() => root.unmount());
    interval.mockRestore();
    sessionStorage.removeItem('seen:demo');
    window.location.hash = '';
    vi.unstubAllGlobals();
  }
});
