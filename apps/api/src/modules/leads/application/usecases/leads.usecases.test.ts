import { describe, expect, it } from 'vitest';
import { AssignLeadUseCase } from './assignLead.usecase.js';
import { ImportLeadsUseCase } from './importLeads.usecase.js';
import { ListLeadsUseCase } from './listLeads.usecase.js';
import { addLead, admin, office, sales1, sales2, world } from '../testing/fakes.js';
import { isStuck } from '../../domain/lead.entity.js';
import { LeadAccess } from '../services/leadAccess.js';
import { BulkAssignLeadsUseCase } from './bulkAssign.usecase.js';
import { RecordCallUseCase } from './calls.usecase.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';

const query = { page: 1, pageSize: 20 };

describe('ListLeadsUseCase scope', () => {
  it('forces Sales to their own leads, whatever filter they ask for', async () => {
    const w = world();
    await addLead(w, { assignedToId: 'sales1' });
    await addLead(w, { phone: '9876500002', assignedToId: 'sales2' });
    const list = new ListLeadsUseCase(
      w.leads,
      w.views,
      async () => 2,
      createBusinessClock('Asia/Kolkata'),
    );

    const asSales = await list.execute(sales1, { ...query, assignedTo: 'sales2' });
    expect(asSales.items.map((i) => i.lead.assignedToId)).toEqual(['sales1']);
  });

  it('lets Admin and Office see everyone, and filter unassigned', async () => {
    const w = world();
    await addLead(w, { assignedToId: 'sales1' });
    await addLead(w, { phone: '9876500002', assignedToId: null });
    const list = new ListLeadsUseCase(
      w.leads,
      w.views,
      async () => 2,
      createBusinessClock('Asia/Kolkata'),
    );
    expect((await list.execute(admin, query)).total).toBe(2);
    expect((await list.execute(office, query)).total).toBe(2);
    expect((await list.execute(admin, { ...query, assignedTo: 'unassigned' })).items).toHaveLength(
      1,
    );
  });
});

describe('finished (won, lost, invalid) leads', () => {
  it('are left out of the list unless asked for', async () => {
    const w = world();
    const ok = await addLead(w, { assignedToId: null, phone: '9876500031' });
    await addLead(w, { assignedToId: null, phone: '9876500032', status: 'INVALID_DATA' });
    await addLead(w, { assignedToId: null, phone: '9876500033', status: 'LOST' });
    await addLead(w, { assignedToId: null, phone: '9876500034', status: 'WON' });
    const list = new ListLeadsUseCase(w.leads, w.views, async () => 7, createBusinessClock('Asia/Kolkata'));
    expect((await list.execute(admin, { ...query, excludeLost: true })).items.map((l) => l.lead.id)).toEqual([ok.id]);
    expect((await list.execute(admin, query)).items).toHaveLength(4);
    const searched = await list.execute(admin, { ...query, excludeLost: true, search: '9876500034' });
    expect(searched.items.map((l) => l.lead.status)).toContain('WON');
  });
});

describe('stuck', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
  it('is true only past the threshold and never for Won/Lost', () => {
    expect(isStuck({ status: 'CONTACTED', statusChangedAt: days(1) }, 2, now)).toBe(false);
    expect(isStuck({ status: 'CONTACTED', statusChangedAt: days(3) }, 2, now)).toBe(true);
    expect(isStuck({ status: 'WON', statusChangedAt: days(30) }, 2, now)).toBe(false);
    expect(isStuck({ status: 'LOST', statusChangedAt: days(30) }, 2, now)).toBe(false);
  });
});

describe('AssignLeadUseCase', () => {
  it('assigns only to sales people, and can unassign', async () => {
    const w = world();
    const lead = await addLead(w, { assignedToId: null });
    const assign = new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, w.views);
    await expect(assign.execute(admin, lead.id, { userId: 'designer1' })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(assign.execute(admin, lead.id, { userId: 'nobody' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect((await assign.execute(admin, lead.id, { userId: 'sales2' })).assigneeName).toBe('Asha');
    expect((await assign.execute(admin, lead.id, { userId: null })).lead.assignedToId).toBeNull();
    w.directory.users.push({ id: 'sales-off', name: 'Off', role: 'SALES', active: false });
    await expect(assign.execute(admin, lead.id, { userId: 'sales-off' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(w.activities.types(lead.id).filter((t) => t === 'ASSIGNED')).toHaveLength(2);
  });

  it('announces lead.assigned only when the assignee really changes', async () => {
    const w = world();
    const lead = await addLead(w, { assignedToId: null });
    const assign = new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, w.views);
    await assign.execute(admin, lead.id, { userId: 'sales2' });
    await assign.execute(admin, lead.id, { userId: 'sales2' }); // no change
    await assign.execute(admin, lead.id, { userId: null });
    expect(w.events.assigned).toEqual([
      {
        leadId: lead.id,
        leadName: 'Mrs Rao',
        leadPhone: '9876500001',
        toUserId: 'sales2',
        byUserId: 'admin1',
        firstOwner: true,
      },
      {
        leadId: lead.id,
        leadName: 'Mrs Rao',
        leadPhone: '9876500001',
        toUserId: null,
        byUserId: 'admin1',
        firstOwner: false,
      },
    ]);
  });
});

describe('Admin as a lead owner', () => {
  it('lets an Admin take a lead, and a Sales leader give one to an Admin', async () => {
    const w = world();
    const mine = await addLead(w, { assignedToId: null });
    const theirs = await addLead(w, { assignedToId: null, phone: '9876500041' });
    const assign = new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, w.views);
    expect((await assign.execute(admin, mine.id, { userId: 'admin1' })).lead.assignedToId).toBe('admin1');
    const leader = { ...sales1, isLead: true };
    expect((await assign.execute(leader, theirs.id, { userId: 'admin1' })).assigneeName).toBe('Owner');
    const options = await new BulkAssignLeadsUseCase(w.leads, w.activities, w.directory, w.events).options(leader);
    expect(options.salespeople.map((p) => p.id)).toEqual(expect.arrayContaining(['admin1', 'sales1', 'sales2']));
  });
});

describe('who may assign', () => {
  const leader = { ...sales1, isLead: true };
  const assignOf = (w: ReturnType<typeof world>) =>
    new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, w.views);

  it('does not let an ordinary sales person assign, not even their own lead', async () => {
    const w = world();
    const mine = await addLead(w, { assignedToId: 'sales1' });
    await expect(assignOf(w).execute(sales1, mine.id, { userId: 'sales2' })).rejects.toMatchObject({ statusCode: 404 });
    expect((await w.leads.findById(mine.id))?.assignedToId).toBe('sales1');
  });

  it('lets a Sales leader assign an unassigned lead or one of theirs, but not unassign', async () => {
    const w = world();
    const free = await addLead(w, { assignedToId: null, phone: '9876500009' });
    const own = await addLead(w, { assignedToId: 'sales1', phone: '9876500010' });
    const other = await addLead(w, { assignedToId: 'sales2', phone: '9876500014' });
    const assign = assignOf(w);
    expect((await assign.execute(leader, free.id, { userId: 'sales2' })).lead.assignedToId).toBe('sales2');
    expect((await assign.execute(leader, own.id, { userId: 'sales2' })).lead.assignedToId).toBe('sales2');
    await expect(assign.execute(leader, other.id, { userId: 'sales1' })).rejects.toMatchObject({ statusCode: 404 });
    const mine = await addLead(w, { assignedToId: 'sales1', phone: '9876500015' });
    await expect(assign.execute(leader, mine.id, { userId: null })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets a Sales leader hand on what Back office owns, but not an ordinary sales person', async () => {
    const w = world();
    const one = await addLead(w, { assignedToId: office.id, phone: '9876500016' });
    const two = await addLead(w, { assignedToId: office.id, phone: '9876500017' });
    await expect(assignOf(w).execute(sales1, one.id, { userId: 'sales1' })).rejects.toMatchObject({ statusCode: 404 });
    expect((await assignOf(w).execute(leader, one.id, { userId: 'sales2' })).lead.assignedToId).toBe('sales2');
    const bulk = new BulkAssignLeadsUseCase(w.leads, w.activities, w.directory, w.events);
    expect(await bulk.assign(leader, { leadIds: [two.id], userId: 'sales1' })).toEqual({ assigned: 1, skipped: 0 });
  });

  it('keeps Office out of assigning', async () => {
    const w = world();
    const lead = await addLead(w, { assignedToId: null });
    await expect(assignOf(w).execute(office, lead.id, { userId: 'sales2' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lets a Sales leader see the unassigned leads, others not', async () => {
    const w = world();
    const free = await addLead(w, { assignedToId: null, phone: '9876500011' });
    await addLead(w, { assignedToId: 'sales2', phone: '9876500012' });
    const list = new ListLeadsUseCase(w.leads, w.views, async () => 7, createBusinessClock('Asia/Kolkata'));
    const asLeader = await list.execute(leader, { ...query, assignedTo: 'unassigned' });
    expect(asLeader.items.map((l) => l.lead.id)).toEqual([free.id]);
    const asSales = await list.execute(sales1, { ...query, assignedTo: 'unassigned' });
    expect(asSales.items).toEqual([]);
  });

  it('with the setting off, a Sales leader no longer deals with unassigned leads', async () => {
    const w = world();
    const free = await addLead(w, { assignedToId: null, phone: '9876500021' });
    const own = await addLead(w, { assignedToId: 'sales1', phone: '9876500022' });
    const off = async () => false;
    const list = new ListLeadsUseCase(w.leads, w.views, async () => 7, createBusinessClock('Asia/Kolkata'), undefined, off);
    // Everything else of the team stays; the unassigned leads drop out, even when asked for.
    expect((await list.execute(leader, query)).items.map((l) => l.lead.id)).toEqual([own.id]);
    expect((await list.execute(leader, { ...query, assignedTo: 'unassigned' })).items).toEqual([]);
    expect((await list.execute(admin, { ...query, assignedTo: 'unassigned' })).items.map((l) => l.lead.id)).toEqual([free.id]);
    await expect(new LeadAccess(w.leads, off).load(free.id, leader)).rejects.toMatchObject({ statusCode: 404 });
    await expect(new LeadAccess(w.leads).load(free.id, leader)).resolves.toBeDefined();
    const assign = new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, w.views, undefined, off);
    await expect(assign.execute(leader, free.id, { userId: 'sales2' })).rejects.toMatchObject({ statusCode: 404 });
    expect((await assign.execute(leader, own.id, { userId: 'sales2' })).lead.assignedToId).toBe('sales2');
    const bulk = new BulkAssignLeadsUseCase(w.leads, w.activities, w.directory, w.events, undefined, off);
    expect(await bulk.assign(leader, { leadIds: [free.id], userId: 'sales2' })).toEqual({ assigned: 0, skipped: 1 });
    expect((await bulk.options(leader)).seesUnassigned).toBe(false);
    expect((await bulk.options(admin)).seesUnassigned).toBe(true);
  });

  it('bulk assigns for leaders and Admin only, and skips what is not theirs to hand out', async () => {
    const w = world();
    const a = await addLead(w, { assignedToId: null, phone: '9876500016' });
    const b = await addLead(w, { assignedToId: 'sales1', phone: '9876500017' });
    const foreign = await addLead(w, { assignedToId: 'sales2', phone: '9876500018' });
    const bulk = new BulkAssignLeadsUseCase(w.leads, w.activities, w.directory, w.events);
    await expect(bulk.assign(sales1, { leadIds: [a.id], userId: 'sales2' })).rejects.toMatchObject({ statusCode: 403 });
    const res = await bulk.assign(leader, { leadIds: [a.id, b.id, foreign.id], userId: 'sales2' });
    expect(res).toEqual({ assigned: 2, skipped: 1 });
    expect((await w.leads.findById(foreign.id))?.assignedToId).toBe('sales2');
    expect(w.events.assigned).toHaveLength(2);
    expect((await bulk.assign(admin, { leadIds: [foreign.id], userId: 'sales1' })).assigned).toBe(1);
    await expect(bulk.assign(admin, { leadIds: [a.id], userId: 'designer1' })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('ImportLeadsUseCase', () => {
  it('creates valid rows, reports invalid and duplicate ones, and never overwrites', async () => {
    const w = world();
    const existing = await addLead(w, { phone: '9876500001', name: 'Original' });
    const importLeads = new ImportLeadsUseCase(w.leads, w.activities);

    const result = await importLeads.execute(office, {
      defaultSource: 'JUSTDIAL',
      rows: [
        { name: 'Asha', phone: '98765 00002' }, //                     ok, default source
        { name: 'Bina', phone: '+91 9876500003', source: 'facebook' }, // ok, source normalised
        { name: 'Dup', phone: '9876500001' }, //                       exists already
        { name: 'Asha again', phone: '9876500002' }, //                repeats inside the file
        { name: '', phone: '123' }, //                                 invalid
        { name: 'Cee', phone: '9876500004', source: 'nonsense', email: 'not-an-email' }, // invalid email
      ],
    });

    expect(result.created).toBe(2);
    expect(result.duplicates).toEqual([
      { row: 3, phone: '9876500001', existingLeadId: existing.id },
      { row: 4, phone: '9876500002', existingLeadId: null },
    ]);
    expect(result.invalid.map((i) => i.row)).toEqual([5, 6]);
    expect(w.leads.rows.find((l) => l.phone === '9876500001')?.name).toBe('Original');
    expect(w.leads.rows.find((l) => l.phone === '9876500002')?.source).toBe('JUSTDIAL');
    expect(w.leads.rows.find((l) => l.phone === '9876500003')?.source).toBe('FACEBOOK');
    expect(
      w.leads.rows.filter((l) => l.createdById === 'office1').every((l) => l.assignedToId === null),
    ).toBe(true);
  });
});

describe('proposal hooks', () => {
  async function setup(status: 'NEW' | 'VISIT' | 'PROPOSAL_SENT' | 'WON' | 'LOST') {
    const { RecordProposalSentUseCase, GetLeadForProposalUseCase } =
      await import('./proposalHooks.usecase.js');
    let t = new Date('2026-11-10T10:00:00Z');
    const w = world(() => t);
    const lead = await addLead(w, { status, statusChangedAt: new Date('2026-11-01T00:00:00Z') });
    return {
      w,
      lead,
      sent: new RecordProposalSentUseCase(w.access, w.leads, w.activities, () => t),
      get: new GetLeadForProposalUseCase(w.access),
    };
  }

  it('moves an open lead to PROPOSAL_SENT, logs both entries and resets statusChangedAt', async () => {
    const { w, lead, sent } = await setup('VISIT');
    await sent.execute(sales1, lead.id, { number: 'VK-2026-0001' });
    expect(w.leads.rows[0]?.status).toBe('PROPOSAL_SENT');
    expect(w.leads.rows[0]?.statusChangedAt).toEqual(new Date('2026-11-10T10:00:00Z'));
    expect(w.activities.types(lead.id)).toEqual(['PROPOSAL_SENT', 'STATUS_CHANGED']);
  });

  it('a second proposal keeps the status but still counts as movement', async () => {
    const { w, lead, sent } = await setup('PROPOSAL_SENT');
    await sent.execute(sales1, lead.id, { number: 'VK-2026-0002' });
    expect(w.leads.rows[0]?.statusChangedAt).toEqual(new Date('2026-11-10T10:00:00Z'));
    expect(w.activities.types(lead.id)).toEqual(['PROPOSAL_SENT']);
  });

  it.each(['WON', 'LOST'] as const)(
    'leaves a %s lead alone (only logs the proposal)',
    async (status) => {
      const { w, lead, sent } = await setup(status);
      await sent.execute(sales1, lead.id, { number: 'VK-2026-0003' });
      expect(w.leads.rows[0]?.status).toBe(status);
      expect(w.leads.rows[0]?.statusChangedAt).toEqual(new Date('2026-11-01T00:00:00Z'));
    },
  );

  it('only gives proposals leads the actor may access', async () => {
    const { lead, get } = await setup('NEW');
    await expect(get.execute(sales2, lead.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(get.execute(sales1, lead.id)).resolves.toMatchObject({ phone: '9876500001' });
  });
});

describe('follow-ups', () => {
  it('counts anything up to the end of the business day as due', async () => {
    const w = world();
    // 20:00 UTC on the 14th is already the 15th in India, so "today" ends at the 15th's midnight.
    const now = () => new Date('2026-11-14T20:00:00Z');
    const list = new ListLeadsUseCase(
      w.leads,
      w.views,
      async () => 2,
      createBusinessClock('Asia/Kolkata'),
      now,
    );
    await list.execute(admin, { page: 1, pageSize: 20, followUpDue: true });
    expect(w.leads.lastFilter?.followUpBefore?.toISOString()).toBe('2026-11-15T18:30:00.000Z');
    await list.execute(admin, { page: 1, pageSize: 20 });
    expect(w.leads.lastFilter?.followUpBefore).toBeUndefined();
  });

  it('filters by overdue, today and the next 7 days', async () => {
    const w = world();
    const list = new ListLeadsUseCase(
      w.leads,
      w.views,
      async () => 2,
      createBusinessClock('Asia/Kolkata'),
      () => new Date('2026-11-14T20:00:00Z'), // the 15th in India
    );
    const window = async (followUp: 'OVERDUE' | 'TODAY' | 'WEEK') => {
      await list.execute(admin, { page: 1, pageSize: 20, followUp });
      return [w.leads.lastFilter?.followUpFrom, w.leads.lastFilter?.followUpBefore].map((d) =>
        d?.toISOString(),
      );
    };
    expect(await window('OVERDUE')).toEqual([undefined, '2026-11-14T18:30:00.000Z']);
    expect(await window('TODAY')).toEqual([
      '2026-11-14T18:30:00.000Z',
      '2026-11-15T18:30:00.000Z',
    ]);
    expect(await window('WEEK')).toEqual([
      '2026-11-14T18:30:00.000Z',
      '2026-11-21T18:30:00.000Z',
    ]);
  });

  it('records the latest answered call as the last contact', async () => {
    const w = world();
    const lead = await addLead(w);
    const record = new RecordCallUseCase(w.access, w.calls, w.leads, w.activities, w.directory);
    const call = (iso: string, answered: boolean) =>
      record.execute(admin, lead.id, {
        startedAt: new Date(iso),
        durationSec: answered ? 60 : 0,
        answered,
      });

    await call('2026-11-10T10:00:00Z', false);
    expect(lead.lastContactedAt).toBeNull();
    await call('2026-11-12T10:00:00Z', true);
    await call('2026-11-11T10:00:00Z', true); // synced late
    expect(lead.lastContactedAt?.toISOString()).toBe('2026-11-12T10:00:00.000Z');
  });
});
