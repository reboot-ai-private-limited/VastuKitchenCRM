/* eslint-disable @typescript-eslint/no-explicit-any */
import { env } from '@/config/env.js';

/**
 * Fills the gaps the demo seeds leave for the role-by-role test pack (docs/e2e-test): a Measurement
 * person and the Measurement lead, and a Design lead. Uses the running API as the demo owner, so
 * passwords are hashed and HR records made exactly as through the screens. Safe to run again:
 * existing people are reused and only their team-lead flag is corrected.
 *
 *   pnpm --filter @vastu/api seed:test-accounts      (API running; DEMO_API_URL to point elsewhere)
 */

const API = process.env['DEMO_API_URL'] ?? `http://localhost:${env.PORT}/api`;
const PASSWORD = 'demo-pass-123';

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
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message ?? ''}`);
  return json.data;
}

const PEOPLE = [
  {
    name: 'Manoj Barman',
    phone: '9000000042',
    role: 'MEASUREMENT',
    desig: 'Measurement Lead',
    head: true,
  },
  {
    name: 'Pintu Das',
    phone: '9000000043',
    role: 'MEASUREMENT',
    desig: 'Site Measurer',
    head: false,
  },
  // Already made by seed-demo (Senior Designer); becomes the design team lead.
  {
    name: 'Dev Mukherjee',
    phone: '9000000013',
    role: 'DESIGNER',
    desig: 'Senior Designer',
    head: true,
  },
];

async function main() {
  if (env.NODE_ENV === 'production')
    throw new Error('Test accounts are never seeded in production.');
  const admin = (
    await call('POST', '/identity/auth/login', undefined, {
      phone: process.env['DEMO_ADMIN_PHONE'] ?? '9000000001',
      password: process.env['DEMO_ADMIN_PASSWORD'] ?? 'demo-admin-123',
    })
  ).accessToken as string;

  const have = new Set(
    ((await call('GET', '/identity/designations?includeInactive=true', admin)) as any[]).map(
      (d) => d.name,
    ),
  );
  for (const p of PEOPLE)
    if (!have.has(p.desig)) {
      await call('POST', '/identity/designations', admin, { name: p.desig, role: p.role });
      have.add(p.desig);
    }

  for (const p of PEOPLE) {
    const user = (
      (await call('GET', `/identity/users?search=${p.phone}`, admin)).items as any[]
    )[0];
    if (!user) {
      await call('POST', '/identity/users', admin, {
        name: p.name,
        phone: p.phone,
        role: p.role,
        isLead: p.head,
        designation: p.desig,
        attendanceType: 'GPS',
        password: PASSWORD,
      });
      console.warn(`  + ${p.name} (${p.role}${p.head ? ', lead' : ''}) ${p.phone}`);
    } else if (!!user.isLead !== p.head) {
      await call('PATCH', `/identity/users/${user.id}`, admin, { isLead: p.head });
      console.warn(`  ~ ${p.name} is ${p.head ? 'now a team lead' : 'no longer a lead'}`);
    } else {
      console.warn(`  = ${p.name} already set`);
    }
  }
  console.warn(`Done. They sign in with "${PASSWORD}".`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
