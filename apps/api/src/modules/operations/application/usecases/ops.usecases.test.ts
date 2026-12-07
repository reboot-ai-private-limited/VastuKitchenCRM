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
  RetiredStartUseCase,
  StartOperationsUseCase,
  RecordPaymentUseCase,
  RemovePaymentUseCase,
  SetOrderValueUseCase,
  RemoveItemFileUseCase,
  RemoveRequirementMediaUseCase,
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
    pay: new RecordPaymentUseCase(w.ctx),
    unpay: new RemovePaymentUseCase(w.ctx),
    orderValue: new SetOrderValueUseCase(w.ctx),
    removeFile: new RemoveItemFileUseCase(w.ctx),
    removeMedia: new RemoveRequirementMediaUseCase(w.ctx),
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
      if (s === 'PAYMENT') await uc.pay.execute(ACCOUNTS, 'p1', { amount: 250000, mode: 'UPI' });
      await uc.complete.execute(who, 'p1', s, {});
    }
  }
  return { w, uc, tick, advance, startAndEstimate };
}

const status = (dto: { stages: Array<{ key: string; status: string }> }, key: string) =>
  dto.stages.find((s) => s.key === key)?.status;

describe('RetiredStartUseCase', () => {
  it('refuses to start production by hand', async () => {
    await expect(
      new RetiredStartUseCase().execute({ id: 'admin1', role: 'ADMIN' }, 'proj1'),
    ).rejects.toThrow(/To-dos/);
  });
});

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
    await uc.pay.execute(ACCOUNTS, 'p1', { amount: 100, mode: 'CASH' });
    await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {});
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
    const { w, tick, startAndEstimate } = setup();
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
    await uc.pay.execute(ACCOUNTS, 'p1', { amount: 5, mode: 'CASH' });
    expect(w.sender.sent.flatMap((x) => x.userIds)).not.toContain('dispatch');
    await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {});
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
    for (const who of [DISPATCH, FACTORY, PROD, INSTALL, DESIGNER]) {
      expect((await uc.get.execute(who, 'p1')).money).toBeNull();
    }
    const acc = await uc.get.execute(ACCOUNTS, 'p1');
    expect(acc.money).toMatchObject({ orderValue: 300000, paid: 250000, balance: 50000 });
    expect(acc.money?.payments[0]).toMatchObject({ amount: 250000, mode: 'UPI' });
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

describe('payment ledger', () => {
  it('takes part payments in any mode, shows paid and balance, and clears with a balance left', async () => {
    const { w, uc, advance } = setup();
    await uc.start.execute(ADMIN, 'p1');
    // An advance, before the factory is done.
    let dto = await uc.pay.execute(ACCOUNTS, 'p1', {
      amount: 120000,
      mode: 'BANK_TRANSFER',
      reference: 'UTR123',
    });
    expect(dto.money).toMatchObject({ paid: 120000, balance: 180000, clearedForDispatch: null });
    expect(w.sender.to('OPS_PAYMENT_RECEIVED')).toEqual(expect.arrayContaining(['sales', 'admin']));
    expect(w.sender.to('OPS_PAYMENT_RECEIVED')).not.toContain('dispatch');
    expect(JSON.stringify(w.projects.activity)).not.toContain('120000');

    await expect(uc.pay.execute(FACTORY, 'p1', { amount: 1, mode: 'CASH' })).rejects.toMatchObject({
      statusCode: 403,
    });
    dto = await uc.pay.execute(ACCOUNTS, 'p1', { amount: 150000, mode: 'CHEQUE' });
    expect(dto.money?.balance).toBe(30000);
    const mistake = dto.money!.payments[1]!.id;
    dto = await uc.unpay.execute(ACCOUNTS, 'p1', mistake);
    expect(dto.money?.paid).toBe(120000);
    dto = await uc.orderValue.execute(ACCOUNTS, 'p1', 280000);
    expect(dto.money?.balance).toBe(160000);
    void advance;
  });

  it('clearing needs a payment or a note saying why, and lets Dispatch in', async () => {
    const { w, uc, advance } = setup();
    await advance('PAYMENT'); // packed, nothing paid yet
    await expect(uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {})).rejects.toMatchObject({
      statusCode: 400,
    });
    const dto = await uc.complete.execute(ACCOUNTS, 'p1', 'PAYMENT', {
      note: 'Owner approved: full payment on handover',
    });
    expect(dto.money?.clearedForDispatch?.note).toBe('Owner approved: full payment on handover');
    expect(w.projects.cleared).toEqual(['p1']);
  });
});

describe('removing files', () => {
  it('the uploader or the stage team removes a list file; the last one unticks the list', async () => {
    const { w, uc, startAndEstimate } = setup();
    w.directory.add('prod2', 'PRODUCTION');
    await startAndEstimate();
    await uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', {
      done: true,
      files: [{ kind: 'FILE', publicId: 'test/projects/p1/ops/cut', fileName: 'cut.xlsx' }],
    });
    // Factory is not the production team and did not upload it.
    await expect(
      uc.removeFile.execute(
        FACTORY,
        'p1',
        'PRODUCTION_LISTS',
        'CUT_LIST',
        'test/projects/p1/ops/cut',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    const dto = await uc.removeFile.execute(
      PROD,
      'p1',
      'PRODUCTION_LISTS',
      'CUT_LIST',
      'test/projects/p1/ops/cut',
    );
    const item = dto.stages.find((s) => s.key === 'PRODUCTION_LISTS')!.items[0]!;
    expect(item.files).toEqual([]);
    expect(item.done).toBe(false);
  });

  it('a requirement photo can be removed by whoever raised it', async () => {
    const { uc, advance } = setup();
    await advance('INSTALLATION');
    const dto = await uc.raise.execute(INSTALL, 'p1', {
      text: 'Loft',
      media: [{ kind: 'IMAGE', publicId: 'test/projects/p1/ops/photo' }],
    });
    const id = dto.requirements[0]!.id;
    expect(dto.requirements[0]!.media[0]!.canRemove).toBe(true);
    const after = await uc.removeMedia.execute(INSTALL, 'p1', id, 'test/projects/p1/ops/photo');
    expect(after.requirements[0]!.media).toEqual([]);
  });

  it('dedupes item files, blocks unticking locked factory order, and hides PAYMENT filters from non-money roles', async () => {
    const { uc, startAndEstimate, advance } = setup('2026-12-10');
    await startAndEstimate();
    await uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', {
      done: true,
      files: [{ kind: 'FILE', publicId: 'test/projects/p1/ops/cut', fileName: 'cut.xlsx' }],
    });
    const duped = await uc.item.execute(PROD, 'p1', 'PRODUCTION_LISTS', 'CUT_LIST', {
      done: true,
      files: [{ kind: 'FILE', publicId: 'test/projects/p1/ops/cut', fileName: 'cut.xlsx' }],
    });
    expect(duped.stages[1]!.items[0]!.files).toHaveLength(1);

    // Move a second setup to PAYMENT with PAYMENT late and verify PRODUCTION role cannot filter stage=PAYMENT
    const s2 = setup('2026-12-10');
    await s2.advance('PAYMENT');
    await s2.uc.forecast.execute(ACCOUNTS, 'p1', 'PAYMENT', { forecastOn: '2026-12-01' });
    expect(
      await s2.uc.list.execute(PROD, { view: 'all', stage: 'PAYMENT', lateOnly: false }),
    ).toEqual([]);
    expect(await s2.uc.list.execute(PROD, { view: 'all', lateOnly: true })).toEqual([]);

    // Factory ordered unticking blocked when removing last file of step 1 while step 2 is done
    const s3 = setup();
    await s3.advance('FACTORY');
    await s3.uc.item.execute(FACTORY, 'p1', 'FACTORY', 'PASTING', {
      done: true,
      files: [{ kind: 'FILE', publicId: 'test/projects/p1/ops/pasting' }],
    });
    await s3.uc.item.execute(FACTORY, 'p1', 'FACTORY', 'CUTTING', { done: true });
    await expect(
      s3.uc.removeFile.execute(FACTORY, 'p1', 'FACTORY', 'PASTING', 'test/projects/p1/ops/pasting'),
    ).rejects.toMatchObject({ statusCode: 409 });
    void advance;
  });
});
