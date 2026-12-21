/* eslint-disable @typescript-eslint/no-explicit-any */
import { env } from '@/config/env.js';

/**
 * Fast-forwards one test project through the Production to-dos, as the right people, so a manual
 * walk can start at any step. Uses the real API (so every rule, alert and chat line happens as it
 * would for a person), with the accounts from `seed:e2e-team`. Local database only: never run it
 * against real data.
 *
 *   pnpm --filter @vastu/api e2e:walk                       list the steps
 *   pnpm --filter @vastu/api e2e:walk -- --to Packing       finish everything BEFORE "Packing"
 *   pnpm --filter @vastu/api e2e:walk -- --to 9 --name "E2E Walk 2"
 *
 * Needs: the API running on a local database, `seed:e2e-team`, and `seed:inventory` (the BOQ needs
 * products). Files are attached as records only (no storage is touched).
 */

const API = process.env['DEMO_API_URL'] ?? `http://localhost:${env.PORT}/api`;
const PASSWORD = 'demo-pass-123';
const ADMIN = { phone: '9000000001', password: 'demo-admin-123' };
const LEAD_OF: Record<string, string> = {
  SALES: '9100000011',
  DESIGNER: '9100000021',
  MEASUREMENT: '9100000031',
  ESTIMATION: '9100000041',
  PRODUCTION: '9100000051',
  OFFICE: '9100000061',
  FACTORY: '9100000071',
  ACCOUNTS: '9100000081',
  DISPATCH: '9100000091',
  INSTALLATION: '9100000101',
};
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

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

const tokens = new Map<string, string>();
async function as(phone: string, password = PASSWORD): Promise<string> {
  let t = tokens.get(phone);
  if (!t) {
    t = (await call('POST', '/identity/auth/login', undefined, { phone, password })).accessToken as string;
    tokens.set(phone, t);
  }
  return t;
}

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Never against production.');
  const admin = await as(ADMIN.phone, ADMIN.password);
  const master = await call('GET', '/todo-master', admin);
  const steps: any[] = master.items;
  const to = arg('to');
  if (!to) {
    steps.forEach((s, i) => console.warn(`${String(i + 1).padStart(2)}  ${s.title}  (${s.team})`));
    console.warn('\nRun with --to <number or name> to finish everything before that step.');
    return;
  }
  const stopAt = /^\d+$/.test(to)
    ? Number(to) - 1
    : steps.findIndex((s) => s.title.toLowerCase().includes(to.toLowerCase()));
  if (stopAt < 0 || stopAt > steps.length) throw new Error(`No such step: ${to}`);

  // The test lead and its project.
  const name = arg('name') ?? 'E2E Walk';
  const sales = await as(LEAD_OF['SALES']!);
  let project = ((await call('GET', `/projects?pageSize=20&search=${encodeURIComponent(name)}`, admin)).items as any[])[0];
  if (!project) {
    const phone = `98${String(Date.now() % 100_000_000).padStart(8, '0')}`;
    const lead = await call('POST', '/leads', sales, { name, phone, source: 'REFERRAL', city: 'Siliguri' });
    await call('POST', `/leads/${lead.id}/status`, sales, { status: 'WON' });
    // The project is made a moment after the status change.
    for (let n = 0; n < 10 && !project; n += 1) {
      await new Promise((r) => setTimeout(r, 500));
      project = ((await call('GET', `/projects?pageSize=20&search=${encodeURIComponent(name)}`, admin)).items as any[])[0];
    }
    if (!project) throw new Error('Winning the lead did not make a project (is "create a project when won" on?).');
    console.warn(`+ lead and project "${project.name}" made`);
  } else console.warn(`= project "${project.name}" already there`);
  const pid: string = project.id;

  const todos = async () => (await call('GET', `/projects/${pid}/todos?status=all&pageSize=100`, admin)) as any;
  const find = async (title: string) => {
    const d = await todos();
    const list: any[] = Array.isArray(d) ? d : (d.items ?? []);
    return list.find((t) => t.title === title);
  };

  for (const step of steps.slice(0, stopAt)) {
    const actor = await as(LEAD_OF[step.team] ?? LEAD_OF['SALES']!);
    let t = await find(step.title);
    if (!t) throw new Error(`The project has no "${step.title}" to-do.`);
    if (t.completed) {
      console.warn(`= ${step.title} already done`);
      continue;
    }
    // A step the Admin may have to open early (waiting for something this script does not do).
    const run = async (token: string) => {
      if (step.measurement) {
        const m = await call('POST', `/todos/${t.id}/measurements`, token, { title: 'Kitchen, final', note: '11 ft L-shape' });
        const id = (m.measurements ?? []).at(-1)?.id;
        await call('POST', `/todos/${t.id}/measurements/${id}/final`, token, { final: true }).catch(async () =>
          call('PUT', `/todos/${t.id}/measurements/${id}/final`, token, { final: true }),
        );
        return;
      }
      if (step.boq) {
        const found: any[] = await call('GET', `/projects/${pid}/boq/products?pageSize=6`, token);
        const lines = found.slice(0, 4).map((v: any, i: number) => ({
          variantId: v.variantId ?? v.id,
          group: (['MATERIAL', 'HARDWARE', 'APPLIANCE', 'STONE'] as const)[i % 4],
          quantity: 2,
        }));
        if (lines.length === 0) throw new Error('No products: run seed:inventory first.');
        await call('PUT', `/projects/${pid}/boq`, token, { lines });
      }
      if (step.needsFile) {
        const file = { publicId: `${env.STORAGE_ROOT_FOLDER}/projects/${pid}/todos/e2e-${step.key}.pdf`, fileName: `${step.title}.pdf`, resourceType: 'raw' };
        await call('PATCH', `/todos/${t.id}`, token, { files: [file] });
      }
      if (step.money) {
        await call('PATCH', `/operations/${pid}/order-value`, admin, { orderValue: 200000 }).catch(() => undefined);
        await call('POST', `/operations/${pid}/payments`, token, { amount: 200000, mode: 'BANK_TRANSFER', reference: 'e2e' });
      }
      await call('POST', `/todos/${t.id}/complete`, token);
    };
    try {
      await run(actor);
    } catch (e) {
      if (!/(waiting|not found|forbidden)/i.test(String(e))) throw e;
      await run(admin);
    }
    console.warn(`✓ ${step.title} (${step.team})`);
  }
  console.warn(`\nDone: ${steps[stopAt] ? `next up is "${steps[stopAt].title}"` : 'every step finished'}. Project: ${project.name} (${pid})`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
