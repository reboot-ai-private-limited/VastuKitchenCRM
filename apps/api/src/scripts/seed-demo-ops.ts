/* eslint-disable @typescript-eslint/no-explicit-any */
import { env } from '@/config/env.js';

/**
 * DEMO DATA for the Production flow and project teams — never for production.
 *
 * Adds people for every department (two estimators, two installers, team leads and the Factory GM
 * as head), six "Demo —" jobs each stopped at a different stage with on-track / at-risk / late /
 * moved dates, staffs every demo job by department, and one demo lead with estimators. Existing
 * projects and people outside the demo are never changed.
 *
 *   1. start the API (pnpm dev:api)
 *   2. pnpm --filter @vastu/api seed:ops
 *
 * Signs in as the demo owner (9000000001 / demo-admin-123) unless DEMO_ADMIN_PHONE and
 * DEMO_ADMIN_PASSWORD are set. Safe to run again: people are reused, existing jobs are only
 * re-staffed.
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

interface StaffDef {
  key: string;
  name: string;
  phone: string;
  role: string;
  desig: string;
  /** Team leader / department head. */
  head?: boolean;
}
const STAFF: StaffDef[] = [
  {
    key: 'est',
    name: 'Ankita Paul',
    phone: '9000000037',
    role: 'ESTIMATION',
    desig: 'Estimator',
    head: true,
  },
  { key: 'est2', name: 'Ritu Das', phone: '9000000039', role: 'ESTIMATION', desig: 'Estimator' },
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
    head: true,
  },
  {
    key: 'factory2',
    name: 'Raju Sarkar',
    phone: '9000000040',
    role: 'FACTORY',
    desig: 'Factory Supervisor',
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
    key: 'install2',
    name: 'Sanjay Roy',
    phone: '9000000041',
    role: 'INSTALLATION',
    desig: 'Installer',
  },
  {
    key: 'salesLead',
    name: 'Rohit Sen',
    phone: '9000000038',
    role: 'SALES',
    desig: 'Sales Manager',
    head: true,
  },
];

/** Who goes on every demo job, per department; the first is the team lead. */
const TEAMS: Record<string, string[]> = {
  ESTIMATION: ['est', 'est2'],
  PRODUCTION: ['prod'],
  OFFICE: ['purchase'],
  FACTORY: ['factory2', 'factory'],
  ACCOUNTS: ['accounts'],
  DISPATCH: ['dispatch'],
  INSTALLATION: ['install', 'install2'],
};

const ITEMS: Record<string, string[]> = {
  FINAL_ESTIMATE: ['FINAL_BOQ'],
  PRODUCTION_LISTS: ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST'],
  FACTORY: ['PASTING', 'CUTTING', 'EDGE_BINDING', 'BORING', 'PACKING'],
};

interface JobDef {
  name: string;
  phone: string;
  customer: string;
  upTo: string;
  ticks?: number;
  /** Days from today the current stage is planned for. */
  forecast: number;
  moved?: string;
  movedTwice?: string;
  requirement?: string;
}
/** Where each demo job stops, and the story its dates tell. */
const JOBS: JobDef[] = [
  {
    name: 'Demo — Kundu Kitchen',
    phone: '9000000207',
    customer: 'Mrs Kundu',
    upTo: 'FINAL_ESTIMATE',
    forecast: 3,
  },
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
];
const ORDER = [
  'FINAL_ESTIMATE',
  'PRODUCTION_LISTS',
  'MATERIAL',
  'FACTORY',
  'PAYMENT',
  'DISPATCH',
  'INSTALLATION',
];
const WORKER: Record<string, string> = {
  FINAL_ESTIMATE: 'est',
  PRODUCTION_LISTS: 'prod',
  MATERIAL: 'purchase',
  FACTORY: 'factory2',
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

  // ── designations and people ──────────────────────────────────────────────
  const have = new Set(
    ((await call('GET', '/identity/designations?includeInactive=true', admin)) as any[]).map(
      (d) => d.name,
    ),
  );
  for (const desig of new Set(STAFF.map((s) => s.desig)))
    if (!have.has(desig)) await call('POST', '/identity/designations', admin, { name: desig });

  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  for (const s of STAFF) {
    const found = (await call('GET', `/identity/users?search=${s.phone}`, admin)).items as any[];
    let user = found[0];
    if (!user) {
      user = await call('POST', '/identity/users', admin, {
        name: s.name,
        phone: s.phone,
        role: s.role,
        isLead: s.head ?? false,
        designation: s.desig,
        attendanceType: 'GPS',
        password: PASSWORD,
      });
      console.warn(`  + ${s.name} (${s.role}${s.head ? ', head' : ''}) ${s.phone}`);
    } else if (!!s.head !== !!user.isLead) {
      user = await call('PATCH', `/identity/users/${user.id}`, admin, { isLead: !!s.head });
      console.warn(`  ~ ${s.name} is ${s.head ? 'now a team head' : 'no longer a head'}`);
    }
    ids[s.key] = user.id;
    tokens[s.key] = await login(s.phone, PASSWORD);
  }

  const staff = (await call('GET', '/identity/users?pageSize=100&active=true', admin))
    .items as any[];
  const sales = staff.find((u) => u.role === 'SALES' && !u.isLead);
  const designer = staff.find((u) => u.role === 'DESIGNER');
  if (!sales || !designer) throw new Error('Needs at least one Sales and one Designer account.');

  const staffProject = async (projectId: string) => {
    await call('PUT', `/projects/${projectId}/team/SALES`, admin, { userIds: [sales.id] });
    await call('PUT', `/projects/${projectId}/team/DESIGNER`, admin, { userIds: [designer.id] });
    for (const [dept, keys] of Object.entries(TEAMS))
      await call('PUT', `/projects/${projectId}/team/${dept}`, admin, {
        userIds: keys.map((k) => ids[k]),
        leadId: ids[keys[0]!],
      });
  };

  // ── demo jobs ────────────────────────────────────────────────────────────
  const existing = (await call('GET', '/projects?pageSize=100&search=Demo', admin)).items as any[];
  for (const job of JOBS) {
    const already = existing.find((p) => p.name === job.name);
    if (already) {
      await staffProject(already.id);
      console.warn(`  = ${job.name} already there (team refreshed)`);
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
    await staffProject(p.id);
    await call('PATCH', `/projects/${p.id}/design-stage`, admin, { designStage: 'APPROVED' });
    await call('POST', `/operations/${p.id}/start`, admin);
    const ops = (who: string, m: string, path: string, body?: unknown) =>
      call(m, `/operations/${p.id}${path}`, who === 'admin' ? admin : tokens[who], body);

    for (const stage of ORDER) {
      const who = WORKER[stage]!;
      if (stage === job.upTo) {
        // The stage the job is at: its dates and partial progress tell the story.
        const first = job.moved ? job.forecast - 4 : job.forecast;
        await ops(who, 'PUT', `/stages/${stage}/forecast`, { forecastOn: day(first) });
        if (job.movedTwice)
          await ops(who, 'PUT', `/stages/${stage}/forecast`, {
            forecastOn: day(job.forecast - 2),
            reason: job.moved,
          });
        if (job.moved)
          await ops(who, 'PUT', `/stages/${stage}/forecast`, {
            forecastOn: day(job.forecast),
            reason: job.movedTwice ?? job.moved,
          });
        for (const item of (ITEMS[stage] ?? []).slice(0, job.ticks ?? 0))
          await ops(who, 'PUT', `/stages/${stage}/items/${item}`, { done: true });
        if (job.requirement)
          await ops(who, 'POST', '/requirements', { text: job.requirement, media: [] });
        // Plan the next stage ahead, so later dates show too.
        const next = ORDER[ORDER.indexOf(stage) + 1];
        if (next && next !== 'PAYMENT')
          await ops('admin', 'PUT', `/stages/${next}/forecast`, {
            forecastOn: day(job.forecast + 4),
          });
        break;
      }
      // Earlier stages: done, against a plan that was met.
      await ops('admin', 'PUT', `/stages/${stage}/forecast`, { forecastOn: day(-3) });
      for (const item of ITEMS[stage] ?? [])
        await ops(who, 'PUT', `/stages/${stage}/items/${item}`, { done: true });
      await ops(who, 'POST', `/stages/${stage}/complete`, {
        ...(stage === 'PAYMENT' ? { payment: { amount: 200000, mode: 'UPI' } } : {}),
      });
    }
    console.warn(`  + ${job.name} → at ${job.upTo}`);
  }

  // ── a lead being estimated ───────────────────────────────────────────────
  const leadPhone = '9000000301';
  const leads = (await call('GET', `/leads?search=${leadPhone}`, admin)).items as any[];
  let lead = leads[0];
  if (!lead) {
    lead = await call('POST', '/leads', admin, {
      name: 'Demo — Mrs Chakraborty',
      phone: leadPhone,
      city: 'Siliguri',
      source: 'WALK_IN',
    });
    await call('POST', `/leads/${lead.id}/status`, admin, { status: 'MEASUREMENT_DONE' });
    await call('POST', `/leads/${lead.id}/status`, admin, { status: 'DESIGN_ESTIMATE_SCHEDULED' });
  }
  await call('PUT', `/leads/${lead.id}/estimators`, admin, {
    userIds: [ids['est'], ids['est2']],
    leadId: ids['est'],
  });
  console.warn('  + Demo — Mrs Chakraborty: lead with two estimators');

  console.warn(
    `\nDone. Every demo account signs in with password "${PASSWORD}":\n` +
      STAFF.map(
        (s) => `  ${s.phone}  ${s.name.padEnd(13)} ${s.role}${s.head ? ' (team head)' : ''}`,
      ).join('\n'),
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
