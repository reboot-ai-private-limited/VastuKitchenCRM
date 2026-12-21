import { describe, expect, it } from 'vitest';
import { WhatsappAccess, type ChatFilter, type WhatsappActor } from '../services/whatsappAccess.js';
import { FakeCrmContacts, FakeWhatsappRepository } from '../testing/fakes.js';
import { ListWhatsappConversationsUseCase } from './whatsapp.usecases.js';

const ADMIN: WhatsappActor = { id: 'admin', role: 'ADMIN' };
const SALES: WhatsappActor = { id: 'sales_a', role: 'SALES' };
const LEADER: WhatsappActor = { id: 'leader', role: 'SALES', isLead: true };

const OWN = '+919830000001'; // sales_a
const EXTRA = '+919830000002'; // sales_a, an "other" number
const LEADERS = '+919830000003';
const FREE = '+919830000004'; // unassigned
const UNKNOWN = '+919830000005';

async function setup(leadersSeeUnassigned = true, leadersSeeAll = true) {
  const repo = new FakeWhatsappRepository();
  const contacts = new FakeCrmContacts();
  const lead = (id: string, phone: string, assignedToId: string | null, extra?: string) => ({
    id,
    name: id,
    phone: phone.slice(3),
    altPhone: null,
    otherPhones: extra ? [{ label: 'Wife', phone: extra.slice(3) }] : [],
    assignedToId,
    teamIds: assignedToId ? [assignedToId] : [],
    customerId: null,
  });
  contacts.leads.push(
    lead('l1', OWN, SALES.id, EXTRA),
    lead('l2', LEADERS, LEADER.id),
    lead('l3', FREE, null),
  );
  for (const address of [OWN, EXTRA, LEADERS, FREE, UNKNOWN]) {
    await repo.findOrCreateConversation({
      businessPhoneNumberId: 'biz',
      customerAddress: address,
      customerPhone: address,
      customerName: null,
    });
  }
  const access = new WhatsappAccess(repo, contacts, async () => leadersSeeUnassigned, async () => leadersSeeAll);
  const list = new ListWhatsappConversationsUseCase(repo, access);
  const seen = async (actor: WhatsappActor, filter: ChatFilter = {}) => {
    const res = await list.execute(actor, { page: 1, pageSize: 20, ...filter });
    expect(res.total).toBe(res.items.length);
    return res.items.map((i) => i.conversation.customerAddress).sort();
  };
  return { list, seen, contacts };
}

describe('WhatsApp chats follow the lead owner', () => {
  it('gives a sales person every number of their own leads, whatever filter they send', async () => {
    const { seen } = await setup();
    for (const filter of [{}, { view: 'all' }, { owner: 'unassigned' }, { owner: LEADER.id }] as const) {
      expect(await seen(SALES, filter)).toEqual([OWN, EXTRA]);
    }
  });

  it('gives a Sales leader all owned and unassigned chats, and unknown numbers', async () => {
    const { seen } = await setup();
    expect(await seen(LEADER)).toEqual([OWN, EXTRA, LEADERS, FREE, UNKNOWN]);
    expect(await seen(LEADER, { view: 'mine' })).toEqual([LEADERS]);
    expect(await seen(LEADER, { owner: SALES.id })).toEqual([OWN, EXTRA]);
    expect(await seen(LEADER, { owner: 'unassigned' })).toEqual([FREE]);
    expect(await seen(LEADER, { owner: 'unknown' })).toEqual([UNKNOWN]);
  });

  it('hides unassigned chats from a Sales leader when the setting is off, but not from Admin', async () => {
    const { seen } = await setup(false);
    expect(await seen(LEADER)).toEqual([OWN, EXTRA, LEADERS, UNKNOWN]);
    expect(await seen(LEADER, { owner: 'unassigned' })).toEqual([]);
    expect(await seen(ADMIN, { owner: 'unassigned' })).toEqual([FREE]);
  });

  it('limits a Sales leader to their own chats when "leaders see every chat" is off', async () => {
    const { seen } = await setup(true, false);
    expect(await seen(LEADER)).toEqual([LEADERS]);
    expect(await seen(LEADER, { owner: 'unknown' })).toEqual([LEADERS]);
    expect(await seen(ADMIN)).toEqual([OWN, EXTRA, LEADERS, FREE, UNKNOWN]);
  });

  it('gives Admin everything, with employee and unknown filters', async () => {
    const { seen } = await setup();
    expect(await seen(ADMIN)).toEqual([OWN, EXTRA, LEADERS, FREE, UNKNOWN]);
    expect(await seen(ADMIN, { owner: 'unknown' })).toEqual([UNKNOWN]);
    expect(await seen(ADMIN, { owner: SALES.id })).toEqual([OWN, EXTRA]);
  });

  it('counts the total before paging', async () => {
    const { list } = await setup();
    const res = await list.execute(SALES, { page: 1, pageSize: 1 });
    expect(res.total).toBe(2);
    expect(res.items).toHaveLength(1);
  });

  it('moves the chats when the lead is reassigned, and labels the number', async () => {
    const { seen, list, contacts } = await setup();
    contacts.leads[0]!.assignedToId = LEADER.id;
    expect(await seen(SALES)).toEqual([]);
    const res = await list.execute(LEADER, { page: 1, pageSize: 20, view: 'mine' });
    const extra = res.items.find((i) => i.conversation.customerAddress === EXTRA);
    expect(extra?.match.phoneLabel).toBe('Wife');
  });

  it('offers Assign to Admin, and to a leader only for unassigned or own-team leads', async () => {
    const { list } = await setup();
    const can = async (actor: WhatsappActor) => {
      const res = await list.execute(actor, { page: 1, pageSize: 20 });
      return res.items
        .filter((i) => i.match.canAssign)
        .map((i) => i.conversation.customerAddress)
        .sort();
    };
    expect(await can(LEADER)).toEqual([LEADERS, FREE]);
    expect(await can(SALES)).toEqual([]);
    expect(await can(ADMIN)).toEqual([OWN, EXTRA, LEADERS, FREE]);
  });
});
