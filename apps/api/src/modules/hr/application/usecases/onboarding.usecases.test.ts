import { describe, expect, it } from 'vitest';
import type { EmployeeProfile, DraftRecord, HrAuditEntry, SalaryRevision, StoredPolicyVersion } from '../../domain/ports.js';
import { OnboardingUseCases } from './onboarding.usecases.js';

const NOW = new Date('2026-12-03T05:00:00Z');
const base = (over: Partial<DraftRecord> = {}): DraftRecord => ({
  id: 'd1', name: 'Ravi', phone: '9876500077', role: 'OFFICE', designation: null, employmentType: 'SALARIED', payBasis: null,
  dailyRate: 0, fixedSalary: 0, canLogin: false, createdAt: NOW, ...over,
});

function setup(draft: DraftRecord) {
  const state = {
    draft: draft as DraftRecord | null,
    live: false,
    profile: null as EmployeeProfile | null,
    revs: [] as Array<{ id: string; userId: string }>,
    policies: [] as StoredPolicyVersion[],
    audit: [] as HrAuditEntry[],
    docsForgotten: 0,
  };
  const uc = new OnboardingUseCases(
    {
      drafts: async () => (state.draft ? [state.draft] : []),
      finish: async () => {
        if (!state.draft) return false;
        state.draft = null;
        state.live = true;
        return true;
      },
      discard: async () => {
        if (!state.draft) return false;
        state.draft = null;
        return true;
      },
      setPhone: async (_id, phone) => {
        if (!state.draft) return false;
        state.draft = { ...state.draft, phone };
        return true;
      },
    },
    {
      find: async () => state.profile,
      all: async () => [],
      findByCode: async () => null,
      save: async () => undefined,
      remove: async () => {
        state.profile = null;
      },
    },
    {
      forUser: async () => state.revs as unknown as SalaryRevision[],
      all: async () => [],
      upsert: async () => ({}) as SalaryRevision,
      remove: async (_u, id) => {
        state.revs = state.revs.filter((r) => r.id !== id);
        return true;
      },
    },
    {
      list: async () => [],
      listAll: async () => state.policies,
      upsert: async () => undefined,
      remove: async (type, scope, from) => {
        const n = state.policies.length;
        state.policies = state.policies.filter((v) => !(v.type === type && v.scope.ref === scope.ref && v.effectiveFrom === from));
        return state.policies.length < n;
      },
    },
    { record: async (e) => void state.audit.push({ ...e, id: String(state.audit.length) }), list: async () => [] },
    { now: () => NOW },
    async () => 2,
    async () => {
      state.docsForgotten++;
    },
  );
  return { state, uc };
}
const profile = (over: Partial<EmployeeProfile> = {}) => ({ userId: 'd1', joiningDate: '2026-12-01', ...over }) as EmployeeProfile;

describe('onboarding progress', () => {
  it('requires explicit off-day pay and a manual OT rate for daily workers', async () => {
    const { uc, state } = setup(base({ role: 'WORKER', employmentType: 'CONTRACTUAL', payBasis: 'DAILY', dailyRate: 700 }));
    state.profile = profile();
    await expect(uc.complete('hr', 'd1')).rejects.toThrow('weekly offs');
    state.profile = profile({ paidWeeklyOffs: false, paidHolidays: true });
    await expect(uc.complete('hr', 'd1')).rejects.toThrow('hourly overtime');
    state.profile.overtime = { type: 'CUSTOM', ratePerHour: 100 };
    await uc.complete('hr', 'd1');
    expect(state.live).toBe(true);
  });
  it('says in plain words what still blocks going live', async () => {
    const { uc } = setup(base());
    const [d] = await uc.list();
    expect(d).toMatchObject({ jobDone: false, payDone: false, documents: 2, canLogin: false });
    expect(d!.missing).toEqual(['Add the joining date (step 3).', 'Set the salary (step 5).']);
  });

  it('a salary revision, or a daily rate for contractual staff, counts as pay', async () => {
    const a = setup(base({ designation: 'Telecaller' }));
    a.state.profile = profile();
    a.state.revs = [{ id: 'r1', userId: 'd1' }];
    expect((await a.uc.get('d1')).missing).toEqual([]);
    const b = setup(base({ designation: 'Helper', employmentType: 'CONTRACTUAL', payBasis: 'DAILY', dailyRate: 0 }));
    b.state.profile = profile();
    expect((await b.uc.get('d1')).missing).toEqual(['Set the daily rate (step 5).']);
    b.state.draft = { ...b.state.draft!, dailyRate: 700 };
    expect((await b.uc.get('d1')).missing).toEqual([]);
  });
});

describe('correcting a draft number', () => {
  it('changes the phone of a draft and audits it', async () => {
    const { uc, state } = setup(base());
    const before = state.draft!.phone;
    const out = await uc.changePhone('hr1', 'd1', '9876543210');
    expect(out.phone).toBe('9876543210');
    expect(state.audit[0]).toMatchObject({ action: 'PHONE_CHANGED', before: { phone: before }, after: { phone: '9876543210' } });
  });
  it('rejects a bad number, and anyone who is not a draft', async () => {
    const { uc } = setup(base());
    await expect(uc.changePhone('hr1', 'd1', '12345')).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.changePhone('hr1', 'nope', '9876543210')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('finishing and discarding', () => {
  it('will not go live while something is missing', async () => {
    const { uc, state } = setup(base({ designation: 'Telecaller' }));
    await expect(uc.complete('hr1', 'd1')).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('joining date') });
    expect(state.live).toBe(false);
  });

  it('goes live when ready, and is audited', async () => {
    const { uc, state } = setup(base({ designation: 'Telecaller' }));
    state.profile = profile();
    state.revs = [{ id: 'r1', userId: 'd1' }];
    await uc.complete('hr1', 'd1');
    expect(state.live).toBe(true);
    expect(state.audit).toMatchObject([{ action: 'ONBOARDED', actorId: 'hr1', entityId: 'd1' }]);
    await expect(uc.complete('hr1', 'd1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('discarding removes everything saved for the draft, and only theirs', async () => {
    const { uc, state } = setup(base());
    state.profile = profile();
    state.revs = [{ id: 'r1', userId: 'd1' }];
    state.policies = [
      { type: 'overtime', scope: { level: 'EMPLOYEE', ref: 'd1' }, effectiveFrom: '2026-12-01' } as StoredPolicyVersion,
      { type: 'overtime', scope: { level: 'EMPLOYEE', ref: 'other' }, effectiveFrom: '2026-12-01' } as StoredPolicyVersion,
    ];
    await uc.discard('hr1', 'd1');
    expect(state).toMatchObject({ draft: null, profile: null, revs: [], docsForgotten: 1 });
    expect(state.policies.map((p) => p.scope.ref)).toEqual(['other']);
    expect(state.audit[0]).toMatchObject({ action: 'DISCARDED' });
  });

  it('never discards someone who is already a real person', async () => {
    const { uc } = setup(base());
    await expect(uc.discard('hr1', 'not-a-draft')).rejects.toMatchObject({ statusCode: 404 });
  });
});
