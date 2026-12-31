import { describe, expect, it } from 'vitest';
import type { NotifyInput } from '@/modules/notifications/notifications.public.js';
import { createEventBus } from '@/shared/events/appEvents.js';
import type { AppContainers } from './container.js';
import { registerSubscribers } from './subscribers.js';

function setup(
  opts: {
    owner?: string | null;
    adminsSeen?: boolean;
    adminsSent?: boolean;
    estimationOff?: boolean;
  } = {},
) {
  const events = createEventBus();
  const sent: NotifyInput[] = [];
  const containers = {
    events,
    hr: {
      contract: {
        departmentNames: async () => new Map([['a', 'Sales'], ['b', 'Design']]),
      },
    },
    leads: {
      contract: {
        getLeadStates: async (ids: string[]) =>
          ids.map((id) => ({ id, assignedToId: opts.owner ?? null })),
      },
    },
    identity: {
      contract: {
        getActiveAdminIds: async () => ['admin1', 'admin2'],
        getUserSummaries: async (ids: string[]) => ids.map((id) => ({ id, name: 'Ravi' })),
        getStaff: async () => [
          { id: 'measLead', role: 'MEASUREMENT', active: true, isLead: true },
          { id: 'meas1', role: 'MEASUREMENT', active: true, isLead: false },
          { id: 'estHead', role: 'ESTIMATION', active: true, isLead: true },
        ],
      },
    },
    settings: {
      contract: {
        get: async (key: string) => {
          if (key === 'leads.measurementLeadAssigns') return true;
          if (key === 'leads.estimationLeadAssigns') return !opts.estimationOff;
          return key === 'proposals.alertAdminsSeen' ? !!opts.adminsSeen : !!opts.adminsSent;
        },
      },
    },
    // The other listeners on `lead.assigned`: hand waiting to-dos to the new owner.
    projects: { contract: { salesOwnerChanged: async () => [] } },
    notifications: {
      contract: {
        notify: async (input: NotifyInput) => {
          sent.push(input);
          return { created: true };
        },
      },
    },
  } as unknown as AppContainers;
  registerSubscribers(containers);
  const settle = () => new Promise((r) => setTimeout(r, 5)); // handlers run on a microtask
  return { events, sent, settle };
}

describe('event subscribers', () => {
  it('alerts the remaining sales owner when a team member changes roles', async () => {
    const { sent, events, settle } = setup();
    events.emit('lead.reassignmentNeeded', {
      ownerId: 'sales1', employeeName: 'EM1', leadId: 'lead1', leadName: 'Kitchen', at: new Date(),
    });
    await settle();
    expect(sent).toEqual([expect.objectContaining({
      userId: 'sales1', type: 'LEAD_REASSIGNMENT_NEEDED',
      ref: { kind: 'LEAD', id: 'lead1' }, body: expect.stringContaining('EM1'),
    })]);
  });

  it('sends the old and new assignments only to the affected employee', async () => {
    const { events, sent, settle } = setup();
    events.emit('employee.roleChanged', { userId: 'staff1', before: 'Sales', after: 'Designer' });
    events.emit('employee.departmentChanged', { userId: 'staff2', before: 'a', after: 'b' });
    await settle();
    expect(sent).toHaveLength(2);
    expect(sent).toContainEqual(expect.objectContaining({
      userId: 'staff1', type: 'EMPLOYEE_ROLE_CHANGED', body: expect.stringContaining('Sales → Designer'),
    }));
    expect(sent).toContainEqual(expect.objectContaining({
      userId: 'staff2', type: 'EMPLOYEE_DEPARTMENT_CHANGED', body: 'Sales → Design',
    }));
  });


  it('tells the sender when a proposal is first opened (keyed, so a replay is harmless)', async () => {
    const { events, sent, settle } = setup();
    events.emit('proposal.seen', {
      proposalId: 'p1',
      leadId: 'l1',
      number: 'VK-2026-0001',
      kind: 'FILES',
      sentById: 'sales1',
      customerName: 'Mrs Rao',
    });
    await settle();
    expect(sent).toEqual([
      {
        userId: 'sales1',
        type: 'PROPOSAL_SEEN',
        title: 'Proposal seen',
        body: 'Mrs Rao just opened proposal VK-2026-0001.',
        ref: { kind: 'PROPOSAL', id: 'p1' },
        dedupeKey: 'proposal-seen:p1',
      },
    ]);
  });

  it('says "brochure" for a brochure and also tells the lead owner; Admins only when switched on', async () => {
    const off = setup({ owner: 'sales2' });
    const e = {
      proposalId: 'b1',
      leadId: 'l1',
      number: 'VK-BR-2026-0001',
      kind: 'BROCHURE' as const,
      sentById: 'sales1',
      customerName: 'Mrs Rao',
    };
    off.events.emit('proposal.seen', e);
    await off.settle();
    expect(off.sent.map((n) => n.userId)).toEqual(['sales1', 'sales2']);
    expect(off.sent[0]).toMatchObject({
      title: 'Brochure seen',
      body: 'Mrs Rao just opened brochure VK-BR-2026-0001.',
    });

    const on = setup({ owner: 'sales1', adminsSeen: true });
    on.events.emit('proposal.seen', e);
    await on.settle();
    expect(on.sent.map((n) => n.userId)).toEqual(['sales1', 'admin1', 'admin2']);
  });

  it('tells the lead owner when someone else sends, never the sender', async () => {
    const e = {
      proposalId: 'p1',
      leadId: 'l1',
      number: 'VK-PR-2026-0001',
      kind: 'FILES' as const,
      sentById: 'sales1',
      customerName: 'Mrs Rao',
    };
    const self = setup({ owner: 'sales1' });
    self.events.emit('proposal.sent', e);
    await self.settle();
    expect(self.sent).toEqual([]);

    const other = setup({ owner: 'sales2', adminsSent: true });
    other.events.emit('proposal.sent', { ...e, sentById: 'admin1' });
    await other.settle();
    expect(other.sent.map((n) => n.userId)).toEqual(['sales2', 'admin2']);
    expect(other.sent[0]).toMatchObject({
      type: 'PROPOSAL_SENT',
      title: 'Proposal sent',
      body: 'Proposal VK-PR-2026-0001 sent to Mrs Rao by Ravi.',
    });
  });

  it('tells the new assignee, but not on self-assignment or unassignment', async () => {
    const { events, sent, settle } = setup();
    const base = { leadId: 'l1', leadName: 'Mrs Rao', leadPhone: '9876500001' };
    events.emit('lead.assigned', { ...base, toUserId: 'sales1', byUserId: 'admin1' });
    events.emit('lead.assigned', { ...base, toUserId: 'admin1', byUserId: 'admin1' });
    events.emit('lead.assigned', { ...base, toUserId: null, byUserId: 'admin1' });
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      userId: 'sales1',
      type: 'LEAD_ASSIGNED',
      body: 'Mrs Rao (9876500001)',
    });
  });

  it('asks only enabled Estimation heads to assign, only when a lead first gets an owner', async () => {
    const base = { leadId: 'l1', leadName: 'Mrs Rao', leadPhone: '9876500001', byUserId: 'admin1' };
    const asked = (sent: NotifyInput[]) =>
      sent.filter((n) => n.title === 'New lead: assign your person').map((n) => n.userId);

    const both = setup();
    both.events.emit('lead.assigned', { ...base, toUserId: 'sales1', firstOwner: true });
    both.events.emit('lead.assigned', { ...base, toUserId: 'sales2', firstOwner: false });
    await both.settle();
    expect(asked(both.sent)).toEqual(['estHead']);

    const one = setup({ estimationOff: true });
    one.events.emit('lead.assigned', { ...base, toUserId: 'sales1', firstOwner: true });
    await one.settle();
    expect(asked(one.sent)).toEqual([]);
  });
});
