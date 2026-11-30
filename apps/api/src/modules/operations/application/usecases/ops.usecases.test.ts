import { describe, expect, it } from 'vitest';
import type { OpsItemKey, OpsStageKey } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import {
  AlertOverdueUseCase,
  CompleteStageUseCase,
  GetOperationsUseCase,
  ListOperationsUseCase,
  RaiseRequirementUseCase,
  ResolveRequirementUseCase,
  SetForecastUseCase,
  SetItemUseCase,
  StartOperationsUseCase,
} from './ops.usecases.js';
import { actor, world } from '../testing/fakes.js';

const ADMIN = actor('admin', 'ADMIN');
const PROD = actor('prod', 'PRODUCTION');
const PURCHASE = actor('purchase', 'OFFICE');
const FACTORY = actor('factory', 'FACTORY');
const ACCOUNTS = actor('accounts', 'ACCOUNTS');
const DISPATCH = actor('dispatch', 'DISPATCH');
const INSTALL = actor('install', 'INSTALLATION');
const SALES = actor('sales', 'SALES');
const DESIGNER = actor('designer', 'DESIGNER');
const EST = actor('est', 'ESTIMATION');

function setup(today?: string) {
  const w = world(today);
  const uc = {
    start: new StartOperationsUseCase(w.ctx),
    get: new GetOperationsUseCase(w.ctx),
    list: new ListOperationsUseCase(w.ctx, w.today),
    forecast: new SetForecastUseCase(w.ctx),
    item: new SetItemUseCase(w.ctx),
    complete: new CompleteStageUseCase(w.ctx),
    raise: new RaiseRequirementUseCase(w.ctx),
    resolve: new ResolveRequirementUseCase(w.ctx),
    overdue: new AlertOverdueUseCase(w.ctx, w.today),
  };
  const tick = (who: typeof ADMIN, stage: OpsStageKey, items: OpsItemKey[]) =>
    items.reduce(
      (p, item) => p.then(() => uc.item.execute(who, 'p1', stage, item, { done: true })),
      Promise.resolve() as Promise<unknown>,
    );
  /** Sends to production and finishes the final estimate, so the production lists are open. */
  async function startAndEstimate() {
    await uc.start.execute(ADMIN, 'p1');
    await uc.item.execute(EST, 'p1', 'FINAL_ESTIMATE', 'FINAL_BOQ', { done: true });
    await uc.complete.execute(EST, 'p1', 'FINAL_ESTIMATE', {});
  }
  /** Runs the job up to (not including) `upTo`. */
  async function advance(upTo: OpsStageKey) {
    const order: OpsStageKey[] = [
      'FINAL_ESTIMATE',
      'PRODUCTION_LISTS',
      'MATERIAL',
      'FACTORY',
      'PAYMENT',
      'DISPATCH',
      'INSTALLATION',
    ];
    await uc.start.execute(DESIGNER, 'p1');
    for (const s of order) {
      if (s === upTo) return;
      if (s === 'FINAL_ESTIMATE') await tick(EST, s, ['FINAL_BOQ']);
      if (s === 'PRODUCTION_LISTS')
        await tick(PROD, s, ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST']);
      if (s === 'FACTORY')
        await tick(FACTORY, s, ['PASTING', 'CUTTING', 'EDGE_BINDING', 'BORING', 'PACKING']);
      const who = {
        FINAL_ESTIMATE: EST,
        PRODUCTION_LISTS: PROD,
        MATERIAL: PURCHASE,
        FACTORY,
        PAYMENT: ACCOUNTS,
        DISPATCH,
        INSTALLATION: INSTALL,
        HANDOVER: SALES,
      }[s];
      await uc.complete.execute(
        who,
        'p1',
        s,
        s === 'PAYMENT' ? { payment: { amount: 250000, mode: 'UPI' } } : {},
      );
    }
  }
  return { w, uc, tick, advance, startAndEstimate };
}

const status = (dto: { stages: Array<{ key: string; status: string }> }, key: string) =>
  dto.stages.find((s) => s.key === key)?.status;

describe('StartOperationsUseCase', () => {
  it('needs an approved design, then opens production lists and moves the project to PRODUCTION', async () => {
    const { w, uc } = setup();
    w.projects.rows[0]!.designStage = 'SHARED';
    await expect(uc.start.execute(ADMIN, 'p1')).rejects.toMatchObject({ statusCode: 409 });
    w.projects.rows[0]!.designStage = 'APPROVED';

    const dto = await uc.start.execute(DESIGNER, 'p1');
    expect(status(dto, 'FINAL_ESTIMATE')).toBe('ACTIVE');
    expect(status(dto, 'PRODUCTION_LISTS')).toBe('LOCKED');
    expect(w.projects.rows[0]!.stage).toBe('PRODUCTION');
    expect(w.sender.to('OPS_STARTED')).toEqual(expect.arrayContaining(['est', 'sales']));
    await expect(uc.start.execute(ADMIN, 'p1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('is not for sales or production staff', async () => {
    const { uc } = setup();
    await expect(uc.start.execute(SALES, 'p1')).rejects.toBeInstanceOf(AppError);
    await expect(uc.start.execute(PROD, 'p1')).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('stage order', () => {
  it('opens Material once the cut list and hardware BOQ are in, and alerts purchase', async () => {
    const { w, uc, tick, startAndEstimate } = setup();
    await startAndEstimate();
    expect(w.sender.to('OPS_STAGE_READY')).toContain('prod');
    await tick(PROD, 'PRODUCTION_LISTS', ['CUT_LIST']);
    expect(status(await uc.get.execute(ADMIN, 'p1'), 'MATERIAL')).toBe('LOCKED');
    await tick(PROD, 'PRODUCTION_LISTS', ['HARDWARE_BOQ']);
    expect(status(await uc.get.execute(ADMIN, 'p1'), 'MATERIAL')).toBe('ACTIVE');
    expect(w.sender.to('OPS_STAGE_READY')).toContain('purchase');
  });

  it('ticks factory steps in order and will not complete a stage with open items', async () => {
    const { uc, advance } = setup();
    await advance('FACTORY');
    await expect(
      uc.item.execute(FACTORY, 'p1', 'FACTORY', 'CUTTING', { done: true }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await uc.item.execute(FACTORY, 'p1', 'FACTORY', 'PASTING', { done: true });
    await expect(uc.complete.execute(FACTORY, 'p1', 'FACTORY', {})).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('lets only the stage department (or Admin) act', async () => {
    const { uc } = setup();
    await uc.start.execute(ADMIN, 'p1');
    await expect(
      uc.item.execute(FACTORY, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', { done: true }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('packing done → ready for payment: Accounts, the salesperson and Admins are told', async () => {
    const { w, advance } = setup();
    await advance('PAYMENT');
    expect(w.sender.to('OPS_READY_FOR_PAYMENT')).toEqual(
      expect.arrayContaining(['accounts', 'sales', 'admin']),
    );
    expect(w.sender.to('OPS_READY_FOR_PAYMENT')).not.toContain('dispatch');
    expect(w.sender.to('OPS_READY_FOR_PAYMENT')).not.toContain('designer');
  });

  it('payment needs an amount; once cleared Dispatch opens, and dispatching moves the project to SITE', async () => {
    const { w, uc, advance } = setup();
    await advance('PAYMENT');
    await expect(uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {})).rejects.toMatchObject({
      statusCode: 400,
    });
    await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {
      payment: { amount: 100, mode: 'CASH' },
    });
    expect(w.sender.to('OPS_STAGE_READY')).toContain('dispatch');
    await uc.complete.execute(DISPATCH, 'p1', 'DISPATCH', {});
    expect(w.projects.rows[0]!.stage).toBe('SITE');
  });

  it('handover is blocked by an open requirement and then closes the project', async () => {
    const { w, uc, advance } = setup();
    await advance('HANDOVER');
    const raised = await uc.raise.execute(INSTALL, 'p1', { text: 'Extra loft shutter', media: [] });
    expect(w.sender.to('OPS_REQUIREMENT')).toEqual(expect.arrayContaining(['sales', 'admin']));
    await expect(uc.complete.execute(SALES, 'p1', 'HANDOVER', {})).rejects.toMatchObject({
      statusCode: 409,
    });
    await uc.resolve.execute(INSTALL, 'p1', raised.requirements[0]!.id, {});
    await uc.complete.execute(SALES, 'p1', 'HANDOVER', {});
    expect(w.projects.closed).toEqual(['p1']);
  });

  it('handover changes nothing when the project cannot close (no Final Delivery post)', async () => {
    const { w, uc, advance } = setup();
    await advance('HANDOVER');
    w.projects.closeError = AppError.conflict('Add a Final Delivery post');
    await expect(uc.complete.execute(SALES, 'p1', 'HANDOVER', {})).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(status(await uc.get.execute(ADMIN, 'p1'), 'HANDOVER')).toBe('ACTIVE');
  });

  it('rejects files from another folder', async () => {
    const { uc, startAndEstimate } = setup();
    await startAndEstimate();
    await expect(
      uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', {
        done: true,
        files: [{ kind: 'FILE', publicId: 'test/projects/p2/ops/x' }],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const ok = await uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', {
      done: true,
      files: [{ kind: 'FILE', publicId: 'test/projects/p1/ops/cut', fileName: 'cut.xlsx' }],
    });
    expect(ok.stages[1]!.items[0]!.files[0]).toMatchObject({
      fileName: 'cut.xlsx',
      downloadUrl: 'dl:test/projects/p1/ops/cut',
    });
  });
});

describe('forecasts', () => {
  it('first date is silent; every move needs a reason, is kept and alerts Admins and the next stage', async () => {
    const { w, uc } = setup();
    await uc.start.execute(ADMIN, 'p1');
    await uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', { forecastOn: '2026-12-05' });
    expect(w.sender.to('OPS_FORECAST_CHANGED')).toEqual([]);

    await expect(
      uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', { forecastOn: '2026-12-08' }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const dto = await uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', {
      forecastOn: '2026-12-08',
      reason: 'Client changed tall unit',
    });
    const stage = dto.stages.find((x) => x.key === 'PRODUCTION_LISTS')!;
    expect(stage.slips).toBe(1);
    expect(stage.forecastChanges.map((c) => [c.from, c.to])).toEqual([
      [null, '2026-12-05'],
      ['2026-12-05', '2026-12-08'],
    ]);
    expect(w.sender.to('OPS_FORECAST_CHANGED')).toEqual(
      expect.arrayContaining(['admin', 'purchase']),
    );
    expect(w.sender.to('OPS_FORECAST_CHANGED')).not.toContain('prod'); // the mover
    expect(w.projects.activity.map((a) => a.type)).toContain('OPS_FORECAST_CHANGED');
  });

  it('never tells Dispatch about a job before payment, even when its date moves', async () => {
    const { w, uc } = setup();
    await uc.start.execute(ADMIN, 'p1');
    await uc.forecast.execute(ADMIN, 'p1', 'DISPATCH', { forecastOn: '2026-12-20' });
    await uc.forecast.execute(ADMIN, 'p1', 'PAYMENT', { forecastOn: '2026-12-15' });
    await uc.forecast.execute(ADMIN, 'p1', 'PAYMENT', {
      forecastOn: '2026-12-18',
      reason: 'Late cheque',
    });
    await uc.forecast.execute(ADMIN, 'p1', 'DISPATCH', {
      forecastOn: '2026-12-22',
      reason: 'Truck',
    });
    expect(w.sender.to('OPS_FORECAST_CHANGED')).not.toContain('dispatch');
  });

  it('overdue: alerts the stage people, Admins and the project team once a day', async () => {
    const { w, uc } = setup('2026-12-10');
    await uc.start.execute(ADMIN, 'p1');
    await uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', { forecastOn: '2026-12-05' });
    expect(await uc.overdue.execute()).toBeGreaterThan(0);
    expect(w.sender.to('OPS_OVERDUE')).toEqual(
      expect.arrayContaining(['prod', 'admin', 'sales', 'designer']),
    );
    expect(w.sender.sent.find((s) => s.alert.type === 'OPS_OVERDUE')?.alert.dedupeKey).toBe(
      'ops-overdue:p1:PRODUCTION_LISTS:2026-12-10',
    );
  });

  it('the team lead gets the alerts instead of the whole team', async () => {
    const { w, uc } = setup('2026-12-10');
    w.directory.add('prod2', 'PRODUCTION');
    w.projects.rows[0]!.memberIds.push('prod2');
    w.projects.rows[0]!.leadIds = ['prod2'];
    await uc.start.execute(ADMIN, 'p1');
    await uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', { forecastOn: '2026-12-05' });
    await uc.overdue.execute();
    expect(w.sender.to('OPS_OVERDUE')).toContain('prod2');
    expect(w.sender.to('OPS_OVERDUE')).not.toContain('prod');
    const dto = await uc.get.execute(PROD, 'p1');
    const lists = dto.stages.find((x) => x.key === 'PRODUCTION_LISTS')!;
    expect(lists.owner?.id).toBe('prod2');
    expect(lists.team.map((m) => [m.id, m.lead])).toEqual([
      ['prod2', true],
      ['prod', false],
    ]);
  });

  it('nobody assigned: the department head and Admins are told it is unstaffed', async () => {
    const { w, uc, tick, startAndEstimate } = setup();
    w.directory.add('purchaseHead', 'OFFICE', { isLead: true });
    w.projects.rows[0]!.memberIds = w.projects.rows[0]!.memberIds.filter((m) => m !== 'purchase');
    await startAndEstimate();
    await tick(PROD, 'PRODUCTION_LISTS', ['CUT_LIST', 'HARDWARE_BOQ']);
    const ready = w.sender.sent.find(
      (s) => s.alert.type === 'OPS_STAGE_READY' && s.alert.title.startsWith('Material'),
    );
    expect(ready?.alert.title).toMatch(/nobody is assigned/);
    expect(ready?.userIds).toEqual(expect.arrayContaining(['purchaseHead', 'admin']));
    expect(ready?.userIds).not.toContain('purchase');
  });

  it('only the people on the project act: someone of the right role but not on it cannot', async () => {
    const { w, uc } = setup();
    w.directory.add('factory2', 'FACTORY');
    await uc.start.execute(ADMIN, 'p1');
    await expect(uc.get.execute(actor('factory2', 'FACTORY'), 'p1')).rejects.toMatchObject({
      statusCode: 404,
    });
    // The Factory GM (head) oversees every job without being added.
    await expect(uc.get.execute(actor('gm', 'FACTORY', true), 'p1')).resolves.toBeDefined();
  });
});

describe('payment visibility', () => {
  it('Dispatch and Installation do not see the job until payment is cleared, then join', async () => {
    const { w, uc, advance } = setup();
    await advance('PAYMENT');
    await expect(uc.get.execute(DISPATCH, 'p1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(uc.get.execute(actor('dhead', 'DISPATCH', true), 'p1')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(await uc.list.execute(DISPATCH, { view: 'mine' })).toEqual([]);
    expect(w.sender.sent.flatMap((s) => s.userIds)).not.toContain('dispatch');
    await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', { payment: { amount: 5, mode: 'CASH' } });
    expect(w.projects.cleared).toEqual(['p1']);
    expect(w.sender.to('OPS_STAGE_READY')).toContain('dispatch');
    const cards = await uc.list.execute(DISPATCH, { view: 'mine' });
    expect(cards.map((c) => c.currentStage)).toEqual(['DISPATCH']);
  });

  it('roles without money rights never get the PAYMENT stage, amount or mode', async () => {
    const { uc, advance } = setup();
    await advance('DISPATCH');
    for (const who of [DISPATCH, FACTORY, PROD, INSTALL, DESIGNER]) {
      const dto = await uc.get.execute(who, 'p1');
      expect(dto.stages.map((s) => s.key)).not.toContain('PAYMENT');
      expect(JSON.stringify(dto)).not.toContain('250000');
    }
    const acc = await uc.get.execute(ACCOUNTS, 'p1');
    expect(acc.stages.find((s) => s.key === 'PAYMENT')?.payment).toMatchObject({
      amount: 250000,
      mode: 'UPI',
    });
  });

  it('a factory person sees a job waiting on payment as waiting on Dispatch', async () => {
    const { uc, advance } = setup();
    await advance('PAYMENT');
    const [card] = await uc.list.execute(FACTORY, { view: 'all' });
    expect(card?.currentStage).toBe('DISPATCH');
  });

  it('my queue holds only jobs whose open stage I work', async () => {
    const { uc, advance } = setup();
    await advance('MATERIAL');
    expect((await uc.list.execute(PURCHASE, { view: 'mine' })).map((c) => c.projectId)).toEqual([
      'p1',
    ]);
    expect(await uc.list.execute(FACTORY, { view: 'mine' })).toEqual([]);
  });
});

describe('final estimate', () => {
  it('comes first: production lists open only once the estimator finishes the final BOQ', async () => {
    const { uc } = setup();
    await uc.start.execute(ADMIN, 'p1');
    await expect(
      uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', { done: true }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(uc.complete.execute(EST, 'p1', 'FINAL_ESTIMATE', {})).rejects.toMatchObject({
      statusCode: 409,
    });
    await uc.item.execute(EST, 'p1', 'FINAL_ESTIMATE', 'FINAL_BOQ', { done: true });
    const dto = await uc.complete.execute(EST, 'p1', 'FINAL_ESTIMATE', {});
    expect(status(dto, 'PRODUCTION_LISTS')).toBe('ACTIVE');
  });
});

describe('repair clearances', () => {
  it('marks every paid job cleared (jobs paid before clearance was recorded)', async () => {
    const { w, advance } = setup();
    await advance('DISPATCH');
    w.projects.cleared = [];
    const { RepairClearancesUseCase } = await import('./ops.usecases.js');
    expect(await new RepairClearancesUseCase(w.ctx).execute()).toBe(1);
    expect(w.projects.cleared).toEqual(['p1']);
  });
});

describe('project status follows production', () => {
  it('sets the step on every change, flags it late, and ends handed over', async () => {
    const { w, uc, advance } = setup('2026-12-10');
    const last = () => w.projects.steps[w.projects.steps.length - 1];
    await uc.start.execute(ADMIN, 'p1');
    expect(last()).toMatchObject({ step: 'FINAL_ESTIMATE', late: false });
    await uc.forecast.execute(EST, 'p1', 'FINAL_ESTIMATE', { forecastOn: '2026-12-05' });
    expect(last()).toMatchObject({ step: 'FINAL_ESTIMATE', late: true });
    w.projects.steps = [];
    await uc.overdue.execute();
    expect(last()).toMatchObject({ step: 'FINAL_ESTIMATE', late: true });

    const { w: w2, uc: uc2, advance: adv2 } = setup();
    await adv2('HANDOVER');
    expect(w2.projects.steps.at(-1)).toMatchObject({ step: 'HANDOVER' });
    await uc2.complete.execute(SALES, 'p1', 'HANDOVER', {});
    expect(w2.projects.steps.at(-1)).toMatchObject({ step: 'HANDED_OVER' });
    void advance;
  });
});
