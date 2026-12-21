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
  boq(projectId: string): Promise<{
    lines: Array<{ variantId: string; label: string; unit: string | null; quantity: number }>;
    salesOrderId: string | null;
  }>;
  dispatch(
    projectId: string,
  ): Promise<{ id: string; title: string; completed: boolean; released: boolean } | null>;
  dispatchReady(): Promise<string[]>;
  goodsGoneOut(projectId: string, byId: string): Promise<boolean>;
  /** Null when the setting is off: the pass only records what left. */
  ship(
    actor: GateActor,
    soId: string,
    wanted: { variantId: string; quantity: number }[],
    ref: string,
  ): Promise<{ deliveries: string[]; short: { variantId: string; quantity: number }[] } | null>;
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
        if (i.variantId) out.set(i.variantId, round((out.get(i.variantId) ?? 0) + i.quantity));
  return out;
};

const itemText = (items: GatePassItemDto[]) =>
  items.map((i) => `${i.label} × ${i.quantity}`).join(', ');

/**
 * Gate passes. Making one is the approval: only the Admin, the Factory team lead, or a role the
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
    const ids = await this.d.dispatchReady();
    return (await this.d.projectNames(ids)).map((p) => ({ projectId: p.id, projectName: p.name }));
  }

  async get(actor: GateActor, passId: string): Promise<GatePassDto> {
    this.assertMayUse(actor);
    return (await this.dtos([await this.require(passId)]))[0]!;
  }

  async forProject(actor: GateActor, projectId: string): Promise<ProjectGatePassDto> {
    this.assertMayUse(actor);
    const { project, dispatch, lines, passes } = await this.state(projectId);
    const blocked = project.closed
      ? 'This project is closed.'
      : !dispatch
        ? 'This project’s to-do list has no Dispatch step.'
        : !dispatch.released
          ? 'Dispatch is not released yet.'
          : null;
    return {
      projectId,
      projectName: project.name,
      siteAddress: project.siteAddress,
      released: blocked === null,
      blocked,
      dispatchDone: dispatch?.completed ?? false,
      lines,
      passes: await this.dtos(passes),
    };
  }

  async create(
    actor: GateActor,
    projectId: string,
    body: CreateGatePassBodyDto,
  ): Promise<GatePassDto> {
    this.assertMayUse(actor);
    const gate = await this.d.repo.project(projectId);
    const { project, dispatch, lines } = await this.state(projectId);
    if (project.closed) throw AppError.conflict('This project is closed.');
    if (!dispatch?.released) throw AppError.conflict('Dispatch is not released yet.');

    const byVariant = new Map(lines.map((l) => [l.variantId, l]));
    const seen = new Set<string>();
    const items: GatePassItemDto[] = body.items.map((i) => {
      if (!i.variantId)
        return { variantId: null, label: i.label!, unit: null, quantity: i.quantity };
      const line = byVariant.get(i.variantId);
      if (!line) throw AppError.badRequest('One of the products is not on the project’s BOQ.');
      if (seen.has(i.variantId)) throw AppError.badRequest(`${line.label} is listed twice.`);
      seen.add(i.variantId);
      if (line.notSending) throw AppError.conflict(`${line.label} is marked "Not sending".`);
      if (i.quantity > line.left)
        throw AppError.badRequest(
          `${line.label}: only ${line.left} of ${line.total} left to send.`,
        );
      return { variantId: i.variantId, label: line.label, unit: line.unit, quantity: i.quantity };
    });

    // Two passes made at once would both see the same quantity left.
    if (!(await this.d.repo.claim(projectId, gate.version)))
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

  async goneOut(
    actor: GateActor,
    passId: string,
    everything: boolean | undefined,
  ): Promise<GatePassDto> {
    this.assertMayUse(actor);
    const before = await this.require(passId);
    const { dispatch } = await this.state(before.projectId);
    // Payment can be taken back after the pass was made.
    if (!dispatch?.released) throw AppError.conflict('Dispatch is not released yet.');
    let pass = await this.d.repo.markGoneOut(passId, actor.id, this.now());
    if (!pass) throw AppError.conflict('This gate pass has already gone out or was cancelled.');

    const notDeducted = await this.deduct(actor, pass);
    if (notDeducted.length > 0) {
      await this.d.repo.setNotDeducted(pass.id, notDeducted);
      pass = { ...pass, notDeducted };
    }
    const stock = notDeducted.length
      ? ` (not taken off stock: ${notDeducted.map((n) => `${n.label} × ${n.quantity}`).join(', ')})`
      : '';
    await this.log(
      actor,
      pass,
      dispatch,
      'gone_out',
      `${itemText(pass.items)}${pass.vehicleNo ? ` · ${pass.vehicleNo}` : ''}`,
      stock,
    );
    await this.finishIfAllSent(actor, pass.projectId, everything);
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

  async setNotSending(
    actor: GateActor,
    projectId: string,
    variantId: string,
    notSending: boolean,
  ): Promise<ProjectGatePassDto> {
    this.assertMayUse(actor);
    const { project, dispatch, lines } = await this.state(projectId);
    if (project.closed) throw AppError.conflict('This project is closed.');
    const line = lines.find((l) => l.variantId === variantId);
    if (!line) throw AppError.notFound('That product is not on the project’s BOQ.');
    if (notSending && line.waiting > 0)
      throw AppError.conflict(
        `${line.label} is on a gate pass that has not gone out. Cancel that first.`,
      );
    await this.d.repo.setNotSending(projectId, variantId, notSending);
    const what = notSending ? 'not_sending' : 'sending';
    await this.d.activity(projectId, actor.id, {
      ...(dispatch ? { todoId: dispatch.id, todoTitle: dispatch.title } : {}),
      what,
      detail: line.label,
    });
    await this.d.audit.record({
      actor,
      action: `gate_pass.${what}`,
      entity: 'GatePass',
      entityId: projectId,
      entityLabel: `${project.name} · ${line.label}`,
    });
    if (notSending) await this.finishIfAllSent(actor, projectId, undefined);
    return this.forProject(actor, projectId);
  }

  /** For the to-do guard: has anything left for this project? */
  async hasGoneOut(projectId: string): Promise<boolean> {
    return (await this.d.repo.ofProject(projectId)).some((p) => p.status === 'GONE_OUT');
  }

  /**
   * Dispatch is done when at least one pass has gone, none is still waiting, and every BOQ line is
   * sent or marked "Not sending". With no BOQ there is nothing to count, so the person says.
   */
  private async finishIfAllSent(
    actor: GateActor,
    projectId: string,
    everything: boolean | undefined,
  ): Promise<void> {
    const { lines, passes } = await this.state(projectId);
    if (!passes.some((p) => p.status === 'GONE_OUT') || passes.some((p) => p.status === 'ISSUED'))
      return;
    const all =
      lines.length > 0
        ? lines.every((l) => l.notSending || l.sent >= l.total)
        : everything === true;
    if (!all || !(await this.d.goodsGoneOut(projectId, actor.id))) return;
    await this.d.audit.record({
      actor,
      action: 'gate_pass.dispatch_done',
      entity: 'GatePass',
      entityId: projectId,
      entityLabel: passes[0]!.projectName,
    });
  }

  private async deduct(actor: GateActor, pass: GatePass): Promise<GatePass['notDeducted']> {
    const wanted = pass.items.flatMap((i) =>
      i.variantId ? [{ variantId: i.variantId, quantity: i.quantity }] : [],
    );
    if (wanted.length === 0) return [];
    const label = new Map(pass.items.map((i) => [i.variantId, i.label]));
    const named = (list: typeof wanted) =>
      list.map((s) => ({ label: label.get(s.variantId) ?? 'Product', quantity: s.quantity }));
    const { salesOrderId } = await this.d.boq(pass.projectId);
    try {
      // With no order there is nothing to deliver; `ship` still says whether the setting is on.
      const done = await this.d.ship(actor, salesOrderId ?? '', wanted, pass.number);
      return done ? named(done.short) : [];
    } catch {
      // The goods have left either way: never undo that over a stock problem.
      return named(wanted);
    }
  }

  private async state(projectId: string) {
    const project = await this.d.project(projectId);
    if (!project) throw AppError.notFound('Project not found.');
    const [dispatch, boq, passes, gate] = await Promise.all([
      this.d.dispatch(projectId),
      this.d.boq(projectId),
      this.d.repo.ofProject(projectId),
      this.d.repo.project(projectId),
    ]);
    const sent = sum(passes, 'GONE_OUT');
    const waiting = sum(passes, 'ISSUED');
    const skip = new Set(gate.notSending);
    const lines: GateLineDto[] = boq.lines.map((l) => {
      const s = sent.get(l.variantId) ?? 0;
      const w = waiting.get(l.variantId) ?? 0;
      return {
        variantId: l.variantId,
        label: l.label,
        unit: l.unit,
        total: l.quantity,
        sent: s,
        waiting: w,
        left: Math.max(0, round(l.quantity - s - w)),
        notSending: skip.has(l.variantId),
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
    extra = '',
  ): Promise<void> {
    await this.d.activity(pass.projectId, actor.id, {
      ...(dispatch ? { todoId: dispatch.id, todoTitle: dispatch.title } : {}),
      what,
      number: pass.number,
      detail: `${detail}${extra}`,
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
        notDeducted: pass.notDeducted,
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
      notDeducted: p.notDeducted,
    }));
  }
}
