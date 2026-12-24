import { describe, expect, it } from 'vitest';
import { addCustomerBodySchema, customerBillingBodySchema } from '@vastu/contracts';
import { admin, sales1, sales2, world } from '../testing/fakes.js';

const sen = { name: 'Mrs Sen', phone: '9811100001', city: 'Siliguri' };

describe('adding a customer', () => {
  it('creates the account and the lead, and shows them with no project yet', async () => {
    const w = world();
    const c = await w.add.execute(sales1, sen);
    expect(c.lead).toMatchObject({ name: 'Mrs Sen', phone: '9811100001', status: 'WON' });
    expect(c.projects).toHaveLength(0);
    expect(c.owner).toEqual({ id: 'sales1', name: 'Ravi' });
    expect(w.identity.accounts.size).toBe(1);
  });

  it('refuses someone who is already a customer, pointing at them; and a staff phone', async () => {
    const w = world();
    const first = await w.add.execute(sales1, sen);
    await expect(w.add.execute(sales1, sen)).rejects.toMatchObject({
      statusCode: 409,
      publicDetails: { existingCustomerId: first.lead.customerId },
    });
    w.identity.staffPhones.add('9811100002');
    await expect(
      w.add.execute(sales1, { name: 'Staff', phone: '9811100002' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('the list', () => {
  it('puts customers with a project first, then by recent activity, and scopes Sales to theirs', async () => {
    const w = world();
    await w.add.execute(sales1, sen);
    const b = await w.add.execute(sales1, { name: 'Mr Das', phone: '9811100002' });
    await w.add.execute(sales2, { name: 'Mr Roy', phone: '9811100003' });
    w.projects.rows.push({
      id: 'p1',
      name: 'Das Wardrobe',
      customerId: b.lead.customerId,
      stage: 'SITE',
      createdAt: new Date('2026-11-05T10:00:00Z'),
    });
    const all = await w.list.execute(admin, { page: 1, pageSize: 24 });
    expect(all.items.map((v) => v.name)).toEqual(['Mr Das', 'Mrs Sen', 'Mr Roy']);
    expect(all.items[0]).toMatchObject({ projects: [{ id: 'p1' }] });
    const mine = await w.list.execute(sales1, { page: 1, pageSize: 24 });
    expect(mine.items.map((v) => v.name).sort()).toEqual(['Mr Das', 'Mrs Sen']);
  });

  it('counts active projects and notices a new project in progress', async () => {
    const w = world();
    const c = await w.add.execute(sales1, sen);
    const id = c.lead.customerId;
    w.projects.rows.push(
      {
        id: 'p1',
        name: 'Kitchen',
        customerId: id,
        stage: 'CLOSED',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'p2',
        name: 'Wardrobe',
        customerId: id,
        stage: 'DESIGN',
        createdAt: new Date('2026-06-01'),
      },
    );
    const v = await w.get.execute(sales1, id);
    expect(v.projects.map((p) => p.id)).toEqual(['p2', 'p1']); // newest first
    await w.start.execute(sales1, id);
    expect(w.leads.started).toEqual([id]);
  });
});

describe('importing customers', () => {
  it('adds the valid rows and reports the rest, one bad row never failing the file', async () => {
    const w = world();
    w.identity.staffPhones.add('9811100009');
    w.leads.plainLeads.add('9811100002'); // already a lead: linked
    const r = await w.importer.execute(sales1, {
      rows: [
        { name: 'Mrs Sen', phone: '9811100001', city: 'Siliguri' },
        { name: 'Mr Das', phone: '+91 98111 00002' },
        { name: '', phone: '9811100003' }, // no name
        { name: 'Bad phone', phone: '12345' },
        { name: 'Mrs Sen again', phone: '9811100001' }, // repeat inside the file
        { name: 'Staff', phone: '9811100009' }, // belongs to staff
      ],
    });
    expect(r.created).toBe(1);
    expect(r.linked).toBe(1);
    expect(r.existing.map((e) => e.row)).toEqual([5]);
    expect(r.invalid.map((i) => i.row)).toEqual([3, 4, 6]);
    expect(w.leads.rows).toHaveLength(2);
  });
});

describe('starting a new project', () => {
  it('puts the lead back in the pipeline, and another Sales person cannot', async () => {
    const w = world();
    const c = await w.add.execute(sales1, sen);
    const v = await w.start.execute(sales1, c.lead.customerId);
    expect(v.lead.status).toBe('NEW');
    await expect(w.start.execute(sales2, c.lead.customerId)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('customer accounts with no lead', () => {
  const lone = { id: 'c-lone', name: 'Sudaksina', phone: '9641498879', createdAt: new Date('2026-12-10T12:00:00Z') };

  it('are in the list like anyone else, flagged, for Admin; Sales never see them', async () => {
    const w = world();
    await w.add.execute(sales1, sen);
    w.identity.extra.push(lone);
    const all = (await w.list.execute(admin, { page: 1, pageSize: 24 })).items;
    expect(all.map((v) => v.name).sort()).toEqual(['Mrs Sen', 'Sudaksina']);
    expect(all.find((v) => v.name === 'Sudaksina')?.lead).toBeNull();
    expect((await w.list.execute(sales1, { page: 1, pageSize: 24 })).items.map((v) => v.name)).toEqual(['Mrs Sen']);
  });

  it('open on their own for Admin, and are not found for Sales', async () => {
    const w = world();
    w.identity.extra.push(lone);
    expect((await w.get.execute(admin, 'c-lone')).lead).toBeNull();
    await expect(w.get.execute(sales1, 'c-lone')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('are removed only while they have neither a lead nor a project', async () => {
    const w = world();
    const c = await w.add.execute(sales1, sen);
    w.identity.extra.push(lone);
    await expect(w.remove.execute(c.id)).rejects.toMatchObject({ statusCode: 409 });
    w.projects.rows.push({ id: 'p1', name: 'X', customerId: 'c-lone', stage: 'DESIGN', createdAt: new Date() });
    await expect(w.remove.execute('c-lone')).rejects.toMatchObject({ statusCode: 409 });
    w.projects.rows = [];
    await w.remove.execute('c-lone');
    expect((await w.list.execute(admin, { page: 1, pageSize: 24 })).items.map((v) => v.name)).toEqual(['Mrs Sen']);
  });
});

describe('tags and billing', () => {
  it("tags a customer with their lead's product interests, and filters by one", async () => {
    const w = world();
    const a = await w.add.execute(sales1, sen);
    await w.add.execute(sales1, { name: 'Mr Das', phone: '9811100002' });
    w.leads.rows.find((l) => l.customerId === a.lead.customerId)!.productsOfInterest = ['WARDROBE'];
    const res = await w.list.execute(sales1, { page: 1, pageSize: 24, type: 'WARDROBE' });
    expect(res.items.map((v) => v.name)).toEqual(['Mrs Sen']);
  });

  it('accepts a real GSTIN in any case, and refuses a wrong one', () => {
    expect(customerBillingBodySchema.parse({ gstin: '19abcde1234f1z5' }).gstin).toBe('19ABCDE1234F1Z5');
    expect(customerBillingBodySchema.safeParse({ gstin: '19ABC' }).success).toBe(false);
    expect(customerBillingBodySchema.parse({ gstin: '' })).toMatchObject({ gstin: null, address: null });
  });
});

describe('where the customer is', () => {
  it('is saved when added and can be edited, within what the person can see', async () => {
    const w = world();
    const c = await w.add.execute(sales1, {
      name: 'Mr Das',
      phone: '9811100077',
      city: 'Siliguri',
      country: 'IN',
      address: '3rd Mile',
    });
    expect(c.address).toBe('3rd Mile');
    const next = { city: 'Thimphu', country: 'BT', address: null };
    await expect(w.details.execute(sales2, c.id, next)).rejects.toMatchObject({ statusCode: 404 });
    expect(await w.details.execute(admin, c.id, next)).toMatchObject(next);
  });
});

describe('a customer with no lead', () => {
  const account = { id: 'cust-x', name: 'Old Buyer', phone: '9811100009', createdAt: new Date('2026-10-01T10:00:00Z') };

  it('gets a record once, so they can be assigned', async () => {
    const w = world();
    w.identity.extra.push(account);
    const first = await w.ensure.execute(admin, account.id);
    expect(first.lead).toMatchObject({ name: 'Old Buyer', customerId: account.id });
    await w.ensure.execute(admin, account.id);
    expect(w.leads.rows).toHaveLength(1);
  });

  it('keeps somebody else\u2019s customer hidden, and refuses an unknown one', async () => {
    const w = world();
    w.identity.extra.push(account);
    await w.ensure.execute(sales1, account.id);
    await expect(w.ensure.execute(sales2, account.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(w.ensure.execute(admin, 'nobody')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('a customer with no number', () => {
  it('accepts a blank number, but not a wrong one', () => {
    expect(addCustomerBodySchema.parse({ name: 'Mrs Sen' }).phone).toBe('');
    expect(addCustomerBodySchema.parse({ name: 'Mrs Sen', phone: '  ' }).phone).toBe('');
    expect(addCustomerBodySchema.parse({ name: 'Mrs Sen', phone: '+91 98111 00001' }).phone).toBe('9811100001');
    expect(addCustomerBodySchema.safeParse({ name: 'Mrs Sen', phone: '12' }).success).toBe(false);
    expect(addCustomerBodySchema.safeParse({ name: 'Mrs Sen', phone: 'abc' }).success).toBe(false);
  });
});
