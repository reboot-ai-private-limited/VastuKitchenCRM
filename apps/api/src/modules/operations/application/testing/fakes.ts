import type { ProjectStep, RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { NewOpsRecord, OpsRecord } from '../../domain/ops.entity.js';
import type {
  ActorRef,
  Alert,
  AlertSenderPort,
  DirectoryUser,
  OpsRepositoryPort,
  ProjectBasics,
  ProjectsGatewayPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import { OpsAlerts } from '../services/opsAlerts.js';
import { OpsViewBuilder } from '../services/opsViews.js';
import { OpsContext } from '../usecases/ops.usecases.js';

/** In-memory ports for use-case tests. */

export class FakeOps implements OpsRepositoryPort {
  rows: OpsRecord[] = [];
  async findByProject(projectId: string) {
    const r = this.rows.find((x) => x.projectId === projectId);
    return r ? structuredClone(r) : null;
  }
  async create(record: NewOpsRecord) {
    if (this.rows.some((x) => x.projectId === record.projectId)) throw AppError.conflict('dup');
    const created = { ...structuredClone(record), id: `ops${this.rows.length + 1}` };
    this.rows.push(created);
    return structuredClone(created);
  }
  async save(record: OpsRecord) {
    const i = this.rows.findIndex((x) => x.id === record.id);
    this.rows[i] = structuredClone(record);
  }
  async listAll() {
    return this.rows.map((r) => structuredClone(r));
  }
  async findWithLateStages(today: string) {
    return this.rows
      .filter((r) =>
        r.stages.some((s) => s.status !== 'DONE' && s.forecastOn && s.forecastOn < today),
      )
      .map((r) => structuredClone(r));
  }
}

export class FakeProjects implements ProjectsGatewayPort {
  rows: ProjectBasics[] = [];
  /** Dispatch / Installation people waiting for clearance, per project (projects module's job). */
  pending = new Map<string, string[]>();
  cleared: string[] = [];
  closed: string[] = [];
  activity: Array<{ projectId: string; type: string; data: Record<string, unknown> }> = [];
  /** Set to make `close` fail like the real one does without a Final Delivery post. */
  closeError: Error | null = null;

  async basics(id: string) {
    return this.rows.find((p) => p.id === id) ?? null;
  }
  async manyBasics(ids: string[]) {
    return this.rows.filter((p) => ids.includes(p.id));
  }
  async setStage(id: string, stage: 'PRODUCTION' | 'SITE') {
    const p = this.rows.find((x) => x.id === id);
    if (p) p.stage = stage;
  }
  steps: Array<{ id: string; step: string; late: boolean }> = [];
  async setStep(id: string, step: ProjectStep, late: boolean) {
    this.steps.push({ id, step, late });
  }
  async setValue(id: string, value: number) {
    const p = this.rows.find((x) => x.id === id);
    if (p) p.value = value;
  }
  async markPaymentCleared(id: string) {
    this.cleared.push(id);
    const p = this.rows.find((x) => x.id === id);
    if (p) p.memberIds = [...p.memberIds, ...(this.pending.get(id) ?? [])];
    this.pending.delete(id);
  }
  async close(_actor: ActorRef, id: string) {
    if (this.closeError) throw this.closeError;
    this.closed.push(id);
    const p = this.rows.find((x) => x.id === id);
    if (p) p.stage = 'CLOSED';
  }
  async recordActivity(
    projectId: string,
    a: { type: string; actorId: string | null; data: Record<string, unknown> },
  ) {
    this.activity.push({ projectId, type: a.type, data: a.data });
  }
}

export class FakeDirectory implements UserDirectoryPort {
  users: DirectoryUser[] = [];
  add(id: string, role: RoleName, opts: { active?: boolean; isLead?: boolean } = {}) {
    this.users.push({
      id,
      name: id,
      role,
      active: opts.active ?? true,
      isLead: opts.isLead ?? false,
    });
  }
  async find(ids: string[]) {
    return this.users.filter((u) => ids.includes(u.id));
  }
  async activeIdsByRole(role: RoleName) {
    return this.users.filter((u) => u.active && u.role === role).map((u) => u.id);
  }
  async activeAdminIds() {
    return this.activeIdsByRole('ADMIN');
  }
  async activeHeadIds(role: RoleName) {
    return this.users.filter((u) => u.active && u.isLead && u.role === role).map((u) => u.id);
  }
}

export class FakeSender implements AlertSenderPort {
  sent: Array<{ userIds: string[]; alert: Alert }> = [];
  async send(userIds: string[], alert: Alert) {
    this.sent.push({ userIds, alert });
  }
  to(type: Alert['type']): string[] {
    return this.sent.filter((s) => s.alert.type === type).flatMap((s) => s.userIds);
  }
}

export const fakeStorage = {
  rootFolder: 'test',
  signImageUpload: () => ({
    url: 'u',
    method: 'POST',
    fileField: 'file',
    fields: {},
    expiresAt: '',
  }),
  signFileUpload: () => ({
    url: 'u',
    method: 'POST',
    fileField: 'file',
    fields: {},
    expiresAt: '',
  }),
  imageUrls: (id: string) => ({ url: `img:${id}`, thumbUrl: `thumb:${id}` }),
  videoUrls: (id: string) => ({ url: `vid:${id}`, thumbUrl: `poster:${id}` }),
  fileUrls: (id: string) => ({ url: `file:${id}`, thumbUrl: null, downloadUrl: `dl:${id}` }),
  deleteAsset: async () => {},
} as unknown as StoragePort;

export const actor = (id: string, role: RoleName, isLead = false): ActorRef => ({
  id,
  role,
  isLead,
});

/** A world with one approved project and one person per department. */
export function world(today = '2026-12-01') {
  const ops = new FakeOps();
  const projects = new FakeProjects();
  const directory = new FakeDirectory();
  const sender = new FakeSender();
  for (const [id, role] of [
    ['admin', 'ADMIN'],
    ['sales', 'SALES'],
    ['designer', 'DESIGNER'],
    ['est', 'ESTIMATION'],
    ['prod', 'PRODUCTION'],
    ['purchase', 'OFFICE'],
    ['factory', 'FACTORY'],
    ['accounts', 'ACCOUNTS'],
    ['dispatch', 'DISPATCH'],
    ['install', 'INSTALLATION'],
    ['cust', 'CUSTOMER'],
  ] as const)
    directory.add(id, role);
  projects.rows.push({
    id: 'p1',
    name: 'Sharma Kitchen',
    // The project team: one person per department (Dispatch / Installation wait for payment).
    memberIds: ['sales', 'designer', 'est', 'prod', 'purchase', 'factory', 'accounts'],
    customerId: 'cust',
    stage: 'DESIGN',
    designStage: 'APPROVED',
    designerId: 'designer',
    siteAddress: 'Siliguri',
    leadIds: [],
    value: 300000,
  });
  projects.pending.set('p1', ['dispatch', 'install']);
  let clock = new Date('2026-12-01T10:00:00Z');
  const views = new OpsViewBuilder(directory, fakeStorage, () => today);
  const alerts = new OpsAlerts(sender, directory);
  const ctx = new OpsContext(
    ops,
    projects,
    views,
    alerts,
    fakeStorage,
    () => clock,
    () => today,
  );
  return {
    ops,
    projects,
    directory,
    sender,
    ctx,
    today: () => today,
    tick: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
  };
}
