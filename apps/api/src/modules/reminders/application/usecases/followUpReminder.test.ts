import { describe, expect, it } from 'vitest';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import type { FollowUpDue, Window } from '../../domain/ports.js';
import { RunRemindersUseCase } from './runReminders.usecase.js';
import {
  CONFIG,
  FakeAdmins,
  FakeComplaintSource,
  FakeLeadSource,
  FakeNotifier,
  FakeProposalSource,
  FakeTodoSource,
} from '../testing/fakes.js';

class Leads extends FakeLeadSource {
  due: FollowUpDue[] = [];
  async findFollowUpsDue(w: Window) {
    return this.due.filter((d) => d.nextFollowUpAt < w.before && d.nextFollowUpAt > w.after);
  }
}

function setup() {
  let now = new Date();
  const leads = new Leads();
  const notifier = new FakeNotifier();
  const run = new RunRemindersUseCase(
    new FakeProposalSource(),
    leads,
    new FakeTodoSource(),
    new FakeComplaintSource(),
    notifier,
    new FakeAdmins(),
    async () => CONFIG,
    () => now,
    createBusinessClock('Asia/Kolkata'),
  );
  return {
    leads,
    notifier,
    run: (iso: string) => {
      now = new Date(iso);
      return run.execute();
    },
  };
}

describe('rule 6 — follow-up day', () => {
  it('tells the owner from 9 am on the day, once', async () => {
    const t = setup();
    t.leads.due.push({
      id: 'l1',
      name: 'Mrs Rao',
      // 10 Dec, 6 pm IST.
      nextFollowUpAt: new Date('2026-12-10T12:30:00Z'),
      nextAction: 'Send revised quote',
      assignedToId: 'sales1',
    });
    // 8:59 am IST on the day: not yet.
    await t.run('2026-12-10T03:29:00Z');
    expect(t.notifier.delivered).toEqual([]);
    // 9:00 am IST.
    const r = await t.run('2026-12-10T03:30:00Z');
    expect(r.followUpDue).toBe(1);
    expect(t.notifier.to('sales1')[0]).toMatchObject({
      type: 'LEAD_FOLLOW_UP',
      title: 'Follow up today',
      body: 'Mrs Rao: Send revised quote',
    });
    await t.run('2026-12-10T08:00:00Z');
    expect(t.notifier.delivered).toHaveLength(1);
  });

  it('not before the day; a missed one still comes, marked missed', async () => {
    const t = setup();
    t.leads.due.push({
      id: 'l2',
      name: 'Mr Sen',
      nextFollowUpAt: new Date('2026-12-11T04:00:00Z'),
      nextAction: null,
      assignedToId: null,
    });
    await t.run('2026-12-10T05:00:00Z');
    expect(t.notifier.delivered).toEqual([]);
    await t.run('2026-12-12T05:00:00Z');
    expect(t.notifier.delivered[0]?.title).toBe('Follow-up missed (2026-12-11)');
  });
});
