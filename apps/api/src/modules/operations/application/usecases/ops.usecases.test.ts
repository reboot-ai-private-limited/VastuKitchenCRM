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
  SetOwnerUseCase,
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

function setup(today?: string) {
  const w = world(today);
  const uc = {
    start: new StartOperationsUseCase(w.ctx),
    get: new GetOperationsUseCase(w.ctx),
    list: new ListOperationsUseCase(w.ctx, w.today),
    forecast: new SetForecastUseCase(w.ctx),
    owner: new SetOwnerUseCase(w.ctx, w.directory),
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
  /** Runs the job up to (not including) `upTo`. */
  async function advance(upTo: OpsStageKey) {
    const order: OpsStageKey[] = [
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
      if (s === 'PRODUCTION_LISTS')
        await tick(PROD, s, ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST']);
      if (s === 'FACTORY')
        await tick(FACTORY, s, ['PASTING', 'CUTTING', 'EDGE_BINDING', 'BORING', 'PACKING']);
      const who = {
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
  return { w, uc, tick, advance };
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
    expect(status(dto, 'PRODUCTION_LISTS')).toBe('ACTIVE');
    expect(status(dto, 'MATERIAL')).toBe('LOCKED');
    expect(w.projects.rows[0]!.stage).toBe('PRODUCTION');
    expect(w.sender.to('OPS_STARTED')).toEqual(expect.arrayContaining(['prod', 'sales']));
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
    const { w, uc, tick } = setup();
    await uc.start.execute(ADMIN, 'p1');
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
    const { uc } = setup();
    await uc.start.execute(ADMIN, 'p1');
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
    expect(ok.stages[0]!.items[0]!.files[0]).toMatchObject({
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
    const stage = dto.stages[0]!;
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

  it('an owner gets the alerts instead of the whole department', async () => {
    const { w, uc } = setup('2026-12-10');
    w.directory.add('prod2', 'PRODUCTION');
    await uc.start.execute(ADMIN, 'p1');
    await uc.owner.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'prod');
    await uc.forecast.execute(PROD, 'p1', 'PRODUCTION_LISTS', { forecastOn: '2026-12-05' });
    await uc.overdue.execute();
    expect(w.sender.to('OPS_OVERDUE')).not.toContain('prod2');
    // A plain department member may take a stage but not hand it to someone else.
    await expect(uc.owner.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'prod2')).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('payment visibility', () => {
  it('Dispatch and Installation do not see the job until payment is cleared', async () => {
    const { uc, advance } = setup();
    await advance('PAYMENT');
    await expect(uc.get.execute(DISPATCH, 'p1')).rejects.toMatchObject({ statusCode: 404 });
    expect(await uc.list.execute(DISPATCH, { view: 'mine' })).toEqual([]);
    await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', { payment: { amount: 5, mode: 'CASH' } });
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
    const [card] = await uc.list.execute(FACTORY, { view: 'all' }).catch(() => [undefined]);
    expect(card).toBeUndefined(); // the board is for Admin and leads
    const [led] = await uc.list.execute(actor('factory', 'FACTORY', true), { view: 'all' });
    expect(led?.currentStage).toBe('DISPATCH');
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
