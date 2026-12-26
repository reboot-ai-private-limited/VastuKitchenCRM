import { gateKey } from '@vastu/contracts';
import type {
  CreateGatePassBodyDto,
  GateLineDto,
  GatePassDto,
  GatePassItemDto,
  GatePassReadyDto,
  GatePassStatus,
  ProjectGatePassDto,
  RoleName,
} from '@vastu/contracts';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { GatePass, GatePassRepositoryPort } from '../domain/gatepass.js';

export interface GateActor {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

export interface GatePassDeps {
  repo: GatePassRepositoryPort;
  project(projectId: string): Promise<{
    name: string;
    customerId: string;
    siteAddress: string | null;
    closed: boolean;
  } | null>;
  projectNames(ids: string[]): Promise<Array<{ id: string; name: string }>>;
  names(userIds: string[]): Promise<Map<string, string>>;
  boq(
    projectId: string,
  ): Promise<Array<{ variantId: string; cutLength?: number | null; cutWidth?: number | null; label: string; unit: string | null; quantity: number }>>;
  dispatch(
    projectId: string,
  ): Promise<{ id: string; title: string; completed: boolean; released: boolean } | null>;
  dispatchReady(includeLocked: boolean): Promise<string[]>;
  /** The setting: must Dispatch be released before goods may leave? */
  requireRelease(): Promise<boolean>;
  activity(projectId: string, actorId: string, data: Record<string, unknown>): Promise<void>;
  audit: AuditPublicContract;
  now?: () => Date;
}

/** Quantities are fractional (metres, sheets): compare and subtract without float dust. */
const round = (n: number) => Math.round(n * 1000) / 1000;

const sum = (passes: GatePass[], status: GatePassStatus) => {
  const out = new Map<string, number>();
  for (const p of passes)
    if (p.status === status)
      for (const i of p.items)
        if (i.variantId) out.set(gateKey(i), round((out.get(gateKey(i)) ?? 0) + i.quantity));
  return out;
};

const itemText = (items: GatePassItemDto[]) =>
  items.map((i) => `${i.label} × ${i.quantity}`).join(', ');

/**
 * Gate passes. They only record what leaves: nothing here changes stock or a to-do.
 * Making one is the approval: only the Admin, the Factory team lead, or a role the
 * Admin gave "Gate pass" to in the matrix may use it (the route checks the section).
 */
export class GatePassService {
  constructor(private readonly d: GatePassDeps) {}
  private now = () => (this.d.now ?? (() => new Date()))();

  private assertMayUse(actor: GateActor): void {
    if (actor.role === 'FACTORY' && actor.isLead !== true)
      throw AppError.forbidden('Only the Factory team lead or an Admin handles gate passes.');
  }

  async list(actor: GateActor, status: GatePassStatus | undefined): Promise<GatePassDto[]> {
    this.assertMayUse(actor);
    return this.dtos(await this.d.repo.list(status));
  }

  async ready(actor: GateActor): Promise<GatePassReadyDto[]> {
    this.assertMayUse(actor);
    const ids = await this.d.dispatchReady(!(await this.d.requireRelease()));
    return (await this.d.projectNames(ids)).map((p) => ({ projectId: p.id, projectName: p.name }));
  }

  async get(actor: GateActor, passId: string): Promise<GatePassDto> {
    this.assertMayUse(actor);
    return (await this.dtos([await this.require(passId)]))[0]!;
  }

  async forProject(actor: GateActor, projectId: string): Promise<ProjectGatePassDto> {
    this.assertMayUse(actor);
    const { project, dispatch, lines, passes } = await this.state(projectId);
    const blocked = await this.blocked(project, dispatch);
    return {
      projectId,
      projectName: project.name,
      siteAddress: project.siteAddress,
      released: blocked === null,
      blocked,
      lines,
      passes: await this.dtos(passes),
    };
  }

  /** Why no pass can be made or let out now; null when it can. */
  private async blocked(
    project: { closed: boolean },
    dispatch: { released: boolean } | null,
  ): Promise<string | null> {
    if (project.closed) return 'This project is closed.';
    if (!(await this.d.requireRelease())) return null;
    if (!dispatch) return 'This project’s to-do list has no Dispatch step.';
    return dispatch.released ? null : 'Dispatch is not released yet.';
  }

  async create(
    actor: GateActor,
    projectId: string,
    body: CreateGatePassBodyDto,
  ): Promise<GatePassDto> {
    this.assertMayUse(actor);
    const version = await this.d.repo.version(projectId);
    const { project, dispatch, lines } = await this.state(projectId);
    const why = await this.blocked(project, dispatch);
    if (why) throw AppError.conflict(why);

    const byKey = new Map(lines.map((l) => [gateKey(l), l]));
    const seen = new Set<string>();
    const items: GatePassItemDto[] = body.items.map((i) => {
      if (!i.variantId)
        return { variantId: null, label: i.label!, unit: null, quantity: i.quantity };
      // An older app leaves out the cut length, or a sheet's width: fine while only one line can be meant.
      const same = lines.filter((l) => l.variantId === i.variantId && (i.cutLength == null || l.cutLength === i.cutLength));
      const line = byKey.get(gateKey({ variantId: i.variantId, cutLength: i.cutLength, cutWidth: i.cutWidth })) ?? (i.cutWidth == null && same.length === 1 ? same[0] : undefined);
      if (!line) throw AppError.badRequest('One of the products is not on the project’s BOQ.');
      if (seen.has(gateKey(line))) throw AppError.badRequest(`${line.label} is listed twice.`);
      seen.add(gateKey(line));
      if (i.quantity > line.left)
        throw AppError.badRequest(
          `${line.label}: only ${line.left} of ${line.total} left to send.`,
        );
      return { variantId: i.variantId, ...(line.cutLength ? { cutLength: line.cutLength } : {}), ...(line.cutWidth ? { cutWidth: line.cutWidth } : {}), label: line.label, unit: line.unit, quantity: i.quantity };
    });

    // Two passes made at once would both see the same quantity left.
    if (!(await this.d.repo.claim(projectId, version)))
      throw AppError.conflict(
        'Another gate pass was just made for this project. Check and try again.',
      );

    const customer = (await this.d.names([project.customerId])).get(project.customerId) ?? null;
    const pass = await this.d.repo.create({
      projectId,
      projectName: project.name,
      customerName: customer,
      siteAddress: body.siteAddress || project.siteAddress,
      items,
      carrierName: body.carrierName,
      carrierPhone: body.carrierPhone || null,
      vehicleNo: body.vehicleNo || null,
      note: body.note || null,
      issuedById: actor.id,
      issuedAt: this.now(),
    });
    await this.log(actor, pass, dispatch, 'made', itemText(pass.items));
    return (await this.dtos([pass]))[0]!;
  }

  async goneOut(actor: GateActor, passId: string): Promise<GatePassDto> {
    this.assertMayUse(actor);
    const before = await this.require(passId);
    const { project, dispatch } = await this.state(before.projectId);
    // Payment can be taken back after the pass was made.
    const why = await this.blocked(project, dispatch);
    if (why) throw AppError.conflict(why);
    const pass = await this.d.repo.markGoneOut(passId, actor.id, this.now());
    if (!pass) throw AppError.conflict('This gate pass has already gone out or was cancelled.');
    await this.log(
      actor,
      pass,
      dispatch,
      'gone_out',
      `${itemText(pass.items)}${pass.vehicleNo ? ` · ${pass.vehicleNo}` : ''}`,
    );
    return (await this.dtos([pass]))[0]!;
  }

  async cancel(actor: GateActor, passId: string, reason: string): Promise<GatePassDto> {
    this.assertMayUse(actor);
    const pass = await this.d.repo.cancel(passId, actor.id, this.now(), reason);
    if (!pass) {
      await this.require(passId);
      throw AppError.conflict('Only a pass that has not gone out can be cancelled.');
    }
    await this.log(actor, pass, await this.d.dispatch(pass.projectId), 'cancelled', reason);
    return (await this.dtos([pass]))[0]!;
  }

  private async state(projectId: string) {
    const project = await this.d.project(projectId);
    if (!project) throw AppError.notFound('Project not found.');
    const [dispatch, boq, passes] = await Promise.all([
      this.d.dispatch(projectId),
      this.d.boq(projectId),
      this.d.repo.ofProject(projectId),
    ]);
    const sent = sum(passes, 'GONE_OUT');
    const waiting = sum(passes, 'ISSUED');
    const lines: GateLineDto[] = boq.map((l) => {
      const s = sent.get(gateKey(l)) ?? 0;
      const w = waiting.get(gateKey(l)) ?? 0;
      return {
        variantId: l.variantId,
        ...(l.cutLength ? { cutLength: l.cutLength } : {}),
        ...(l.cutWidth ? { cutWidth: l.cutWidth } : {}),
        label: l.label,
        unit: l.unit,
        total: l.quantity,
        sent: s,
        waiting: w,
        left: Math.max(0, round(l.quantity - s - w)),
      };
    });
    return { project, dispatch, lines, passes };
  }

  private async require(passId: string): Promise<GatePass> {
    const pass = await this.d.repo.findById(passId);
    if (!pass) throw AppError.notFound('Gate pass not found.');
    return pass;
  }

  /** The project chat / Dispatch to-do history, and the audit log. */
  private async log(
    actor: GateActor,
    pass: GatePass,
    dispatch: { id: string; title: string } | null,
    what: 'made' | 'gone_out' | 'cancelled',
    detail: string,
  ): Promise<void> {
    await this.d.activity(pass.projectId, actor.id, {
      ...(dispatch ? { todoId: dispatch.id, todoTitle: dispatch.title } : {}),
      what,
      number: pass.number,
      detail,
    });
    await this.d.audit.record({
      actor,
      action: `gate_pass.${what}`,
      entity: 'GatePass',
      entityId: pass.id,
      entityLabel: `${pass.number} · ${pass.projectName}`,
      after: {
        status: pass.status,
        carrier: pass.carrierName,
        vehicle: pass.vehicleNo,
        items: pass.items,
        ...(what === 'cancelled' ? { reason: detail } : {}),
      },
    });
  }

  private async dtos(passes: GatePass[]): Promise<GatePassDto[]> {
    const ids = new Set(
      passes.flatMap((p) =>
        [p.issuedById, p.goneOutById, p.cancelledById].filter((x): x is string => !!x),
      ),
    );
    const names = ids.size ? await this.d.names([...ids]) : new Map<string, string>();
    const person = (id: string) => ({ id, name: names.get(id) ?? 'Someone' });
    return passes.map((p) => ({
      id: p.id,
      number: p.number,
      projectId: p.projectId,
      projectName: p.projectName,
      customerName: p.customerName,
      siteAddress: p.siteAddress,
      status: p.status,
      items: p.items,
      carrierName: p.carrierName,
      carrierPhone: p.carrierPhone,
      vehicleNo: p.vehicleNo,
      note: p.note,
      issuedBy: person(p.issuedById),
      issuedAt: p.issuedAt.toISOString(),
      goneOut:
        p.goneOutById && p.goneOutAt
          ? { by: person(p.goneOutById), at: p.goneOutAt.toISOString() }
          : null,
      cancelled:
        p.cancelledById && p.cancelledAt
          ? {
              by: person(p.cancelledById),
              at: p.cancelledAt.toISOString(),
              reason: p.cancelReason ?? '',
            }
          : null,
    }));
  }
}
