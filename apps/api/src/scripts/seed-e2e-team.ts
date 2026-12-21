/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { buildIdentityContainer } from '@/modules/identity/identity.container.js';

/**
 * A team to click through the app with, one lead and one member per team, and nothing else (no
 * leads, projects or stock): the role-by-role test starts from an empty business. Never for
 * production. Run with the API up; safe to run again (people that exist are left as they are).
 *
 *   pnpm --filter @vastu/api seed:e2e-team          (DEMO_API_URL to point at another API)
 *
 * Everyone signs in with the password below; the Admin with `ADMIN_PASSWORD`.
 */

const API = process.env['DEMO_API_URL'] ?? `http://localhost:${env.PORT}/api`;
const PASSWORD = 'demo-pass-123';
const ADMIN = { name: 'Owner', phone: '9000000001', password: 'demo-admin-123' };

type Person = [name: string, phone: string, role: string, isLead: boolean];
const TEAM: Person[] = [
  ['Rohan Sales Lead', '9100000011', 'SALES', true],
  ['Neha Sales', '9100000012', 'SALES', false],
  ['Dev Design Lead', '9100000021', 'DESIGNER', true],
  ['Sneha Design', '9100000022', 'DESIGNER', false],
  ['Manoj Measure Lead', '9100000031', 'MEASUREMENT', true],
  ['Pintu Measure', '9100000032', 'MEASUREMENT', false],
  ['Esha Estimate Lead', '9100000041', 'ESTIMATION', true],
  ['Farhan Estimate', '9100000042', 'ESTIMATION', false],
  ['Prakash Production Lead', '9100000051', 'PRODUCTION', true],
  ['Pooja Production', '9100000052', 'PRODUCTION', false],
  ['Om Office Lead', '9100000061', 'OFFICE', true],
  ['Ria Office', '9100000062', 'OFFICE', false],
  ['Gopal Factory GM', '9100000071', 'FACTORY', true],
  ['Farid Factory', '9100000072', 'FACTORY', false],
  ['Anita Accounts Lead', '9100000081', 'ACCOUNTS', true],
  ['Amit Accounts', '9100000082', 'ACCOUNTS', false],
  ['Dinesh Dispatch Lead', '9100000091', 'DISPATCH', true],
  ['Deepa Dispatch', '9100000092', 'DISPATCH', false],
  ['Imran Install Lead', '9100000101', 'INSTALLATION', true],
  ['Ishan Install', '9100000102', 'INSTALLATION', false],
  ['Tarun Technician Lead', '9100000111', 'TECHNICIAN', true],
  ['Bikash Technician', '9100000112', 'TECHNICIAN', false],
  ['Hema HR Lead', '9100000121', 'HR', true],
  ['Harsh HR', '9100000122', 'HR', false],
];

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

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Test accounts are never seeded in production.');
  await mongoose.connect(env.MONGO_URI);
  if (!(await mongoose.model('User').exists({ role: 'ADMIN', active: true }))) {
    await buildIdentityContainer().bootstrap.createAdmin.execute(ADMIN);
    console.warn(`Created the Admin (${ADMIN.phone} / ${ADMIN.password}).`);
  }
  await mongoose.disconnect();

  const admin = (
    await call('POST', '/identity/auth/login', undefined, {
      phone: process.env['DEMO_ADMIN_PHONE'] ?? ADMIN.phone,
      password: process.env['DEMO_ADMIN_PASSWORD'] ?? ADMIN.password,
    })
  ).accessToken as string;

  for (const [name, phone, role, isLead] of TEAM) {
    const found = ((await call('GET', `/identity/users?search=${phone}`, admin)).items as any[])[0];
    if (found) {
      console.warn(`  = ${name} already there`);
      continue;
    }
    await call('POST', '/identity/users', admin, {
      name,
      phone,
      role,
      isLead,
      attendanceType: 'GPS',
      password: PASSWORD,
    });
    console.warn(`  + ${name} (${role}${isLead ? ', team lead' : ''}) ${phone}`);
  }
  console.warn(`Done. Everyone signs in with "${PASSWORD}".`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
