import { describe, expect, it } from 'vitest';
import type { RoleName } from '@vastu/contracts';
import { ProjectContractUseCases } from './timeline.usecases.js';
import { GetProjectUseCase, ListProjectsUseCase, SetTeamUseCase, TeamCandidatesUseCase } from './projects.usecases.js';
import { admin, sales1, seedProject, world } from '../testing/fakes.js';

function setup() {
  const w = world();
  const person = (id: string, role: RoleName) =>
    w.directory.users.push({
      id,
      name: id,
      phone: `98${id.length}0000000`.slice(0, 10),
      role,
      designation: null,
      active: true,
    });
  person('inst1', 'INSTALLATION');
  person('inst2', 'INSTALLATION');
  person('fac1', 'FACTORY');
  person('fac2', 'FACTORY');
  return {
    w,
    team: new SetTeamUseCase(w.access, w.projects, w.directory, w.alerts, w.projectViews),
    get: new GetProjectUseCase(w.access, w.projectViews),
    list: new ListProjectsUseCase(w.projects, w.leads, w.projectViews),
    contract: new ProjectContractUseCases(w.access, w.projects, w.activities),
  };
}
const gm = { id: 'gm', role: 'FACTORY' as const, isLead: true };
const instHead = { id: 'ih', role: 'INSTALLATION' as const, isLead: true };

describe('project teams', () => {
  it('scopes Sales picks and assignments to open projects and keeps clearance rules', async () => {
    const { w, team } = setup();
    const candidates = new TeamCandidatesUseCase(w.directory, w.access);
    const p = await seedProject(w);
    const head = { id: 'head', role: 'SALES' as const, isLead: true };
    w.leads.reports.set(head.id, [sales1.id]);
    for (const actor of [sales1, head]) {
      expect(await candidates.execute(actor, p.id, 'FACTORY')).toHaveLength(2);
      const result = await team.execute(actor, p.id, 'INSTALLATION', { userIds: ['inst1'] });
      expect(result.project.pendingMemberIds).toContain('inst1');
      expect(result.assignedSales).toBe(true);
      await expect(team.execute(actor, p.id, 'HR', { userIds: [] })).rejects.toMatchObject({ statusCode: 403 });
    }
    const closed = await seedProject(w, { stage: 'CLOSED' });
    await expect(team.execute(sales1, closed.id, 'FACTORY', { userIds: [] })).rejects.toMatchObject({ statusCode: 409 });
    w.leads.reports.clear();
    await expect(candidates.execute(head, p.id, 'SALES')).rejects.toThrow();
    await expect(team.execute(head, p.id, 'SALES', { userIds: [] })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('the Admin or that department head staffs a department, and names its lead', async () => {
    const { w, team } = setup();
    const p = await seedProject(w, { stage: 'PRODUCTION' });
    const v = await team.execute(gm, p.id, 'FACTORY', {
      userIds: ['fac1', 'fac2'],
      leadId: 'fac2',
    });
    expect(v.members.filter((m) => m.role === 'FACTORY').map((m) => [m.id, m.teamLead])).toEqual([
      ['fac1', false],
      ['fac2', true],
    ]);
    // A head cannot staff another department; plain staff cannot staff at all.
    await expect(
      team.execute(gm, p.id, 'INSTALLATION', { userIds: ['inst1'] }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      team.execute({ id: 'fac1', role: 'FACTORY' }, p.id, 'FACTORY', { userIds: ['fac1'] }),
    ).rejects.toMatchObject({ statusCode: 403 });
    // Only people of that department.
    await expect(
      team.execute(admin, p.id, 'FACTORY', { userIds: ['inst1'] }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('replacing a team keeps everyone else and moves the lead', async () => {
    const { w, team } = setup();
    const p = await seedProject(w, { stage: 'PRODUCTION' });
    await team.execute(admin, p.id, 'FACTORY', { userIds: ['fac1', 'fac2'], leadId: 'fac1' });
    const v = await team.execute(admin, p.id, 'FACTORY', { userIds: ['fac2'] });
    expect(v.project.memberIds).toEqual(['designer1', 'tech1', 'fac2']);
    expect(v.project.leadIds).toEqual(['fac2']);
  });

  it('Installation added before payment waits: not a member, hears nothing, joins on clearance', async () => {
    const { w, team, get, contract } = setup();
    const p = await seedProject(w, { stage: 'PRODUCTION' });
    const v = await team.execute(admin, p.id, 'INSTALLATION', { userIds: ['inst1'] });
    expect(v.project.memberIds).not.toContain('inst1');
    expect(v.members.find((m) => m.id === 'inst1')?.waiting).toBe(true);
    expect(w.sender.ofType('PROJECT_ASSIGNED')).toEqual([]);
    const inst = { id: 'inst1', role: 'INSTALLATION' as const };
    await expect(get.execute(inst, p.id)).rejects.toMatchObject({ statusCode: 404 });
    // Their head does not see it either before clearance.
    await expect(get.execute(instHead, p.id)).rejects.toMatchObject({ statusCode: 404 });

    await contract.markPaymentCleared(p.id);
    await expect(get.execute(inst, p.id)).resolves.toBeDefined();
    await expect(get.execute(instHead, p.id)).resolves.toBeDefined();
    // Added after clearance: straight in.
    const after = await team.execute(admin, p.id, 'INSTALLATION', { userIds: ['inst1', 'inst2'] });
    expect(after.project.memberIds).toEqual(expect.arrayContaining(['inst1', 'inst2']));
  });

  it('a department head oversees projects past design (list and open), not design ones', async () => {
    const { w, get, list } = setup();
    const design = await seedProject(w, { name: 'In design' });
    const prod = await seedProject(w, { name: 'In production', stage: 'PRODUCTION' });
    await expect(get.execute(gm, prod.id)).resolves.toBeDefined();
    await expect(get.execute(gm, design.id)).rejects.toMatchObject({ statusCode: 404 });
    const { items } = await list.execute(gm, { page: 1, pageSize: 20 } as never);
    expect(items.map((v) => v.project.name)).toEqual(['In production']);
  });

  it('blocks team edits before stage visibility / payment clearance and on closed projects', async () => {
    const { w, team } = setup();
    const design = await seedProject(w, { stage: 'DESIGN' });
    // Factory GM cannot staff a project still in DESIGN.
    await expect(
      team.execute(gm, design.id, 'FACTORY', { userIds: ['fac1'] }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Installation head cannot staff before payment clearance.
    const prod = await seedProject(w, { stage: 'PRODUCTION' });
    await expect(
      team.execute(instHead, prod.id, 'INSTALLATION', { userIds: ['inst1'] }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Closed project cannot have its team changed.
    const closed = await seedProject(w, { stage: 'CLOSED' });
    await expect(
      team.execute(admin, closed.id, 'FACTORY', { userIds: ['fac1'] }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
