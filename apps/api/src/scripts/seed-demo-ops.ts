/* eslint-disable @typescript-eslint/no-explicit-any */
import { env } from '@/config/env.js';

/**
 * DEMO DATA for the Production (operations) flow — never for production.
 *
 * Adds one person per operations department (plus a Sales leader) and six "Demo —" jobs, each
 * stopped at a different stage, with forecast dates that are on track, at risk, late and moved.
 * Existing projects and people are never changed.
 *
 *   1. start the API (pnpm dev:api)
 *   2. pnpm --filter @vastu/api seed:ops
 *
 * Signs in as the demo owner (9000000001 / demo-admin-123) unless DEMO_ADMIN_PHONE and
 * DEMO_ADMIN_PASSWORD are set. Safe to run twice: staff are reused, existing demo jobs skipped.
 */

const API = process.env['DEMO_API_URL'] ?? `http://localhost:${env.PORT}/api`;
const PASSWORD = 'demo-pass-123';
const DAY = 86_400_000;

async function call(method: string, path: string, token?: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Client': 'mobile',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      `${method} ${path} → ${res.status} ${json.message ?? ''} ${JSON.stringify(json.data ?? '')}`,
    );
  return json.data;
}
const login = async (phone: string, password: string): Promise<string> =>
  (await call('POST', '/identity/auth/login', undefined, { phone, password })).accessToken;

/** `YYYY-MM-DD`, `days` from today (negative = in the past). */
const day = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

const STAFF = [
  {
    key: 'prod',
    name: 'Priya Basak',
    phone: '9000000031',
    role: 'PRODUCTION',
    desig: 'Production Planner',
  },
  {
    key: 'purchase',
    name: 'Suman Saha',
    phone: '9000000032',
    role: 'OFFICE',
    desig: 'Purchase Executive',
  },
  {
    key: 'factory',
    name: 'Gopal Mondal',
    phone: '9000000033',
    role: 'FACTORY',
    desig: 'Factory GM',
  },
  {
    key: 'accounts',
    name: 'Mitali Dutta',
    phone: '9000000034',
    role: 'ACCOUNTS',
    desig: 'Accounts Executive',
  },
  {
    key: 'dispatch',
    name: 'Rakesh Thapa',
    phone: '9000000035',
    role: 'DISPATCH',
    desig: 'Dispatch Supervisor',
  },
  {
    key: 'install',
    name: 'Bijoy Barman',
    phone: '9000000036',
    role: 'INSTALLATION',
    desig: 'Installation Lead',
  },
  {
    key: 'estimation',
    name: 'Ankita Paul',
    phone: '9000000037',
    role: 'ESTIMATION',
    desig: 'Estimator',
  },
  {
    key: 'salesLead',
    name: 'Rohit Sen',
    phone: '9000000038',
    role: 'SALES',
    desig: 'Sales Manager',
    isLead: true,
  },
] as const;
type Key = (typeof STAFF)[number]['key'];

const LISTS = ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST'];
const STEPS = ['PASTING', 'CUTTING', 'EDGE_BINDING', 'BORING', 'PACKING'];

/** Where each demo job stops, and the story its dates tell. */
const JOBS = [
  {
    name: 'Demo — Bose Kitchen',
    phone: '9000000201',
    customer: 'Mr Bose',
    upTo: 'PRODUCTION_LISTS',
    ticks: 1,
    forecast: 2,
    moved: 'Client asked to change the tall unit',
  },
  {
    name: 'Demo — Ghosh Kitchen',
    phone: '9000000202',
    customer: 'Mrs Ghosh',
    upTo: 'MATERIAL',
    forecast: -2,
    moved: 'Laminate delayed by the supplier',
    movedTwice: 'Hardware vendor short on hinges',
  },
  {
    name: 'Demo — Paul Kitchen',
    phone: '9000000203',
    customer: 'Mr Paul',
    upTo: 'FACTORY',
    ticks: 3,
    forecast: 6,
  },
  {
    name: 'Demo — Dey Kitchen',
    phone: '9000000204',
    customer: 'Mrs Dey',
    upTo: 'PAYMENT',
    forecast: 1,
  },
  {
    name: 'Demo — Saha Kitchen',
    phone: '9000000205',
    customer: 'Mr Saha',
    upTo: 'DISPATCH',
    forecast: 1,
  },
  {
    name: 'Demo — Roy Kitchen',
    phone: '9000000206',
    customer: 'Mrs Roy',
    upTo: 'INSTALLATION',
    forecast: -1,
    requirement: 'Customer wants an extra loft shutter above the fridge',
  },
] as const;
const ORDER = ['PRODUCTION_LISTS', 'MATERIAL', 'FACTORY', 'PAYMENT', 'DISPATCH', 'INSTALLATION'];
const WORKER: Record<string, Key> = {
  PRODUCTION_LISTS: 'prod',
  MATERIAL: 'purchase',
  FACTORY: 'factory',
  PAYMENT: 'accounts',
  DISPATCH: 'dispatch',
  INSTALLATION: 'install',
};

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Demo data is never seeded in production.');
  const admin = await login(
    process.env['DEMO_ADMIN_PHONE'] ?? '9000000001',
    process.env['DEMO_ADMIN_PASSWORD'] ?? 'demo-admin-123',
  );

  // ── designations and staff ───────────────────────────────────────────────
  const have = new Set(
    ((await call('GET', '/identity/designations?includeInactive=true', admin)) as any[]).map(
      (d) => d.name,
    ),
  );
  for (const s of STAFF)
    if (!have.has(s.desig)) await call('POST', '/identity/designations', admin, { name: s.desig });

  const tokens = {} as Record<Key, string>;
  for (const s of STAFF) {
    const found = (await call('GET', `/identity/users?search=${s.phone}`, admin)).items as any[];
    if (found.length === 0) {
      await call('POST', '/identity/users', admin, {
        name: s.name,
        phone: s.phone,
        role: s.role,
        isLead: 'isLead' in s ? s.isLead : false,
        designation: s.desig,
        attendanceType: 'GPS',
        password: PASSWORD,
      });
      console.warn(`  + ${s.name} (${s.role}${'isLead' in s ? ', leader' : ''}) ${s.phone}`);
    }
    tokens[s.key] = await login(s.phone, PASSWORD);
  }

  // The project team on every demo job: a salesperson and a designer from the existing demo staff.
  const staff = (await call('GET', '/identity/users?pageSize=100&active=true', admin))
    .items as any[];
  const sales = staff.find((u) => u.role === 'SALES' && !u.isLead);
  const designer = staff.find((u) => u.role === 'DESIGNER');
  if (!sales || !designer) throw new Error('Needs at least one Sales and one Designer account.');

  // ── demo jobs ────────────────────────────────────────────────────────────
  const existing = (await call('GET', '/projects?pageSize=100&search=Demo', admin)).items as any[];
  for (const job of JOBS) {
    if (existing.some((p) => p.name === job.name)) {
      console.warn(`  = ${job.name} already there`);
      continue;
    }
    const customer = await call('POST', '/identity/customers', admin, {
      name: job.customer,
      phone: job.phone,
    });
    const p = await call('POST', '/projects', admin, {
      customerId: customer.id,
      name: job.name,
      siteAddress: 'Siliguri',
      value: 350000 + Math.round(Math.random() * 30) * 10000,
    });
    await call('PUT', `/projects/${p.id}/members`, admin, {
      memberIds: [sales.id],
      designerId: designer.id,
    });
    await call('PATCH', `/projects/${p.id}/design-stage`, admin, { designStage: 'APPROVED' });
    await call('POST', `/operations/${p.id}/start`, admin);
    const ops = (who: Key | 'admin', m: string, path: string, body?: unknown) =>
      call(m, `/operations/${p.id}${path}`, who === 'admin' ? admin : tokens[who], body);

    for (const stage of ORDER) {
      const who = WORKER[stage]!;
      const isLast = stage === job.upTo;
      if (isLast) {
        // The stage the job is at: its dates and partial progress tell the story.
        const first = 'moved' in job ? job.forecast - 4 : job.forecast;
        await ops(who, 'PUT', `/stages/${stage}/forecast`, { forecastOn: day(first) });
        if ('movedTwice' in job)
          await ops(who, 'PUT', `/stages/${stage}/forecast`, {
            forecastOn: day(job.forecast - 2),
            reason: job.moved,
          });
        if ('moved' in job)
          await ops(who, 'PUT', `/stages/${stage}/forecast`, {
            forecastOn: day(job.forecast),
            reason: 'movedTwice' in job ? job.movedTwice : job.moved,
          });
        const items = stage === 'PRODUCTION_LISTS' ? LISTS : stage === 'FACTORY' ? STEPS : [];
        const ticks = 'ticks' in job ? job.ticks : 0;
        for (const item of items.slice(0, ticks))
          await ops(who, 'PUT', `/stages/${stage}/items/${item}`, { done: true });
        if ('requirement' in job)
          await ops(who, 'POST', '/requirements', { text: job.requirement, media: [] });
        // Plan the next stage ahead, so the board shows dates further along too.
        const next = ORDER[ORDER.indexOf(stage) + 1];
        if (next && next !== 'PAYMENT')
          await ops('admin', 'PUT', `/stages/${next}/forecast`, {
            forecastOn: day(job.forecast + 4),
          });
        break;
      }
      // Earlier stages: done, with a forecast that was met.
      await ops('admin', 'PUT', `/stages/${stage}/forecast`, { forecastOn: day(-3) });
      if (stage === 'PRODUCTION_LISTS')
        for (const item of LISTS)
          await ops(who, 'PUT', `/stages/${stage}/items/${item}`, { done: true });
      if (stage === 'FACTORY')
        for (const item of STEPS)
          await ops(who, 'PUT', `/stages/${stage}/items/${item}`, { done: true });
      await ops(who, 'POST', `/stages/${stage}/complete`, {
        ...(stage === 'PAYMENT' ? { payment: { amount: 200000, mode: 'UPI' } } : {}),
      });
    }
    console.warn(`  + ${job.name} → at ${job.upTo}`);
  }

  console.warn(
    `\nDone. Every new account signs in with password "${PASSWORD}":\n` +
      STAFF.map(
        (s) => `  ${s.phone}  ${s.name.padEnd(13)} ${s.role}${'isLead' in s ? ' (leader)' : ''}`,
      ).join('\n'),
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
