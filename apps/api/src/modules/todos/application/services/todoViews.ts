import type { TodoDto } from '@vastu/contracts';
import { hidesMoney } from '@/shared/access/permissions.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import {
  DESIGN_KEY,
  isDispatchStep,
  dateAtRisk,
  isLocked,
  mayOverride,
  pendingFor,
  mayChangeStatus,
  mayAddMeasurement,
  mayMarkFinal,
} from '../../domain/plan.rules.js';
import { statusesFor } from '@vastu/contracts';
import type { BusinessToday, DirectoryUser, UserDirectoryPort } from '../../domain/ports.js';
import type { Todo } from '../../domain/todo.entity.js';

export interface TodoView {
  todo: Todo;
  assignees: Array<{ id: string; name: string }>;
  notifyOnDone: Array<{ id: string; name: string }>;
  createdByName: string | null;
  completedByName: string | null;
  images: Array<{
    publicId: string;
    url: string;
    thumbUrl: string;
    width: number | null;
    height: number | null;
  }>;
  isOverdue: boolean;
  canDelete: boolean;
  files: Array<{
    publicId: string;
    fileName: string;
    resourceType: 'image' | 'raw';
    url: string;
    addedBy: string | null;
    addedAt: string | null;
  }>;
  charge: number | null;
  system: TodoDto['system'];
  measurements?: TodoDto['measurements'];
}

/** Open and past its due date, judged by the business calendar. */
export function isOverdue(todo: Pick<Todo, 'dueOn' | 'completedAt'>, today: string): boolean {
  return todo.completedAt === null && todo.dueOn !== null && todo.dueOn < today;
}

/** Who is looking: the Admin flag, and their department and lead flag for team-lead powers. */
export interface TodoViewer {
  id: string;
  isAdmin: boolean;
  role?: string | undefined;
  isLead?: boolean | undefined;
}

function systemView(todo: Todo, siblings: Todo[], who: TodoViewer): TodoDto['system'] {
  const isAdmin = who.isAdmin;
  const s = todo.system;
  if (!s) return null;
  return {
    team: s.team,
    stage: s.stage ?? null,
    ...(s.boq ? { boq: true } : {}),
    ...(isDispatchStep(todo, siblings) ? { gatePass: true } : {}),
    ...(s.stage === 'Production' || isDispatchStep(todo, siblings) ? { orderStatus: true } : {}),
    ...(s.key === 'HANDOVER' ? { handover: true } : {}),
    ...(s.measurement
      ? {
          measurement: true,
          canAddMeasurement: !isLocked(todo) && !s.skippedReason && mayAddMeasurement(who, todo),
          canMarkFinal: !isLocked(todo) && !s.skippedReason && mayMarkFinal(who, todo),
        }
      : {}),
    highImpact: s.highImpact,
    needsFile: s.needsFile,
    paymentPercent: s.money ? (s.paymentPercent ?? 100) : null,
    clearedReason: s.clearedReason ?? null,
    locked: isLocked(todo),
    prerequisiteIds: siblings
      .filter((d) => d.system && !d.system.money && s.waitsFor.includes(d.system.key))
      .map((d) => d.id),
    // A hidden payment step is named only as "Office".
    waitingFor: todo.completedAt
      ? []
      : pendingFor(todo, siblings).map((d) => (d.system?.money && !isAdmin ? 'Office' : d.title)),
    skippedReason: s.skippedReason,
    overrideReason: s.overrideReason,
    checkAgain: s.checkAgain,
    dateAtRisk: dateAtRisk(todo, siblings),
    canOverride: mayOverride(who, s.team) && !todo.completedAt,
    statuses: statusesFor(s.key, s.statuses),
    status: todo.completedAt
      ? (statusesFor(s.key, s.statuses).at(-1) ?? null)
      : (s.status ?? statusesFor(s.key, s.statuses)[0] ?? null),
    canChangeStatus:
      !todo.completedAt && !isLocked(todo) && mayChangeStatus(who, todo),
    ...(s.key === DESIGN_KEY ? { approvesDesign: true } : {}),
  };
}

export class TodoViewBuilder {
  constructor(
    private readonly directory: UserDirectoryPort,
    private readonly storage: StoragePort,
    private readonly today: BusinessToday,
    private readonly now: () => Date = () => new Date(),
    /** Every to-do of a project, to say what a locked one waits for. */
    private readonly siblings: (projectId: string) => Promise<Todo[]> = async () => [],
  ) {}

  private async seesMoney(userId: string, isAdmin: boolean): Promise<boolean> {
    if (isAdmin) return true;
    const user = (await this.directory.find([userId]))[0];
    return user ? !hidesMoney(user.role) : false;
  }

  async build(todos: Todo[], who: TodoViewer): Promise<TodoView[]> {
    const viewer = { ...who, seesMoney: await this.seesMoney(who.id, who.isAdmin) };
    const ids = new Set<string>();
    for (const t of todos) {
      t.assigneeIds.forEach((i) => ids.add(i));
      t.notifyOnDoneIds.forEach((i) => ids.add(i));
      ids.add(t.createdById);
      if (t.completedById) ids.add(t.completedById);
      t.files.forEach((f) => f.addedById && ids.add(f.addedById));
      t.measurements?.forEach((m) => ids.add(m.byId));
    }
    const users = new Map<string, DirectoryUser>(
      (await this.directory.find([...ids])).map((u) => [u.id, u]),
    );
    const person = (id: string) => ({ id, name: users.get(id)?.name ?? 'Someone' });
    const today = this.today(this.now());

    const projects = new Map<string, Todo[]>();
    for (const id of new Set(todos.filter((t) => t.system).map((t) => t.projectId)))
      projects.set(id, await this.siblings(id));

    return todos.map((todo) => ({
      todo,
      assignees: todo.assigneeIds.map(person),
      notifyOnDone: todo.notifyOnDoneIds.map(person),
      createdByName: users.get(todo.createdById)?.name ?? null,
      completedByName: todo.completedById ? (users.get(todo.completedById)?.name ?? null) : null,
      images: todo.images.map((img) => ({
        publicId: img.publicId,
        ...this.storage.imageUrls(img.publicId),
        width: img.width,
        height: img.height,
      })),
      isOverdue: isOverdue(todo, today),
      canDelete: !todo.system && (viewer.isAdmin || todo.createdById === viewer.id),
      files: todo.files.map((f) => ({
        publicId: f.publicId,
        fileName: f.fileName,
        resourceType: f.resourceType,
        addedBy: f.addedById ? (users.get(f.addedById)?.name ?? null) : null,
        addedAt: f.addedAt?.toISOString() ?? null,
        url: this.storage.fileUrls(f.publicId, 'FILE', {
          resourceType: f.resourceType,
          format: f.fileName.split('.').pop() ?? null,
        }).url,
      })),
      ...(todo.system?.measurement
        ? {
            measurements: (todo.measurements ?? []).map((m) => ({
              id: m.id,
              title: m.title,
              note: m.note,
              files: m.files.map((f) => ({
                ...f,
                url:
                  f.resourceType === 'video'
                    ? this.storage.videoUrls(f.publicId).url
                    : this.storage.fileUrls(f.publicId, 'FILE', {
                        resourceType: f.resourceType,
                        format: f.fileName.split('.').pop() ?? null,
                      }).url,
              })),
              by: person(m.byId),
              at: m.at.toISOString(),
              final: m.final,
              leadEntryId: m.leadEntryId,
            })),
          }
        : {}),
      charge: viewer.seesMoney ? (todo.charge ?? null) : null,
      system: systemView(todo, projects.get(todo.projectId) ?? [], who),
    }));
  }
}
