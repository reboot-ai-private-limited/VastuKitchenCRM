import { describe, expect, it } from 'vitest';
import type {
  BoardDto,
  HrPolicyDto,
  SalarySheetDto,
  StockItemDto,
  StockMovementDto,
  TargetsSheetDto,
} from '@vastu/contracts';
import type { HrPublicContract } from '@/modules/hr/hr.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerHrAndStocksTools } from './hr-stocks.tools.js';

const HR_USER: AiActor = { id: 'u_hr_1', role: 'HR', isLead: false };
const OFFICE_USER: AiActor = { id: 'u_off_1', role: 'OFFICE', isLead: false };
const DESIGNER_USER: AiActor = { id: 'u_des_1', role: 'DESIGNER', isLead: false };

const SAMPLE_STOCK: StockItemDto = {
  id: '507f1f77bcf86cd799439011',
  name: 'Blum Soft-Close Hinge',
  category: 'Hardware',
  unit: 'pcs',
  rate: null,
  quantity: 120,
  minLevel: 20,
  level: 'OK',
  archived: false,
  updatedAt: '2026-12-04T09:00:00.000Z',
};

describe('HR & Inventory tools', () => {
  it('enforces HR vs OFFICE vs DESIGNER boundaries and gates payroll finalization, stock recount, and HR policy changes with WRITE_APPROVAL', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    let finalizedMonths = 0;
    let savedPolicies = 0;
    let recordedMovements = 0;

    const fakeHr = {
      getAttendanceBoard: async () =>
        ({
          date: '2026-12-04',
          offDay: false,
          counts: { present: 14, absent: 2, missingOut: 0 },
          items: [],
        }) satisfies BoardDto,
      getSalarySheet: async (month) =>
        ({
          month,
          generated: true,
          weeklyOff: 'SUN',
          workingDays: 26,
          finalizedAt: null,
          rows: [],
          totals: { fixedSalary: 500000, payable: 480000 },
        }) satisfies SalarySheetDto,
      generateSalarySheet: async (month) =>
        ({
          month,
          generated: true,
          weeklyOff: 'SUN',
          workingDays: 26,
          finalizedAt: null,
          rows: [],
          totals: { fixedSalary: 500000, payable: 480000 },
        }) satisfies SalarySheetDto,
      finalizeSalarySheet: async (_actorId, month) => {
        finalizedMonths += 1;
        return {
          month,
          generated: true,
          weeklyOff: 'SUN',
          workingDays: 26,
          finalizedAt: '2026-12-04T10:00:00.000Z',
          rows: [],
          totals: { fixedSalary: 500000, payable: 480000 },
        } satisfies SalarySheetDto;
      },
      setTarget: async (_actorId, month, userId, amount) =>
        ({
          month,
          rows: [{ userId, amount, carriedFrom: null }],
        }) satisfies TargetsSheetDto,
      savePolicy: async () => {
        savedPolicies += 1;
        return {} as HrPolicyDto;
      },
    } as Partial<HrPublicContract> as HrPublicContract;

    const fakeStocks = {
      recordMovement: async (_actor, _itemId, body) => {
        recordedMovements += 1;
        return {
          item: { ...SAMPLE_STOCK, quantity: SAMPLE_STOCK.quantity + body.quantity },
          movement: {
            id: 'mov_1',
            itemId: SAMPLE_STOCK.id,
            type: body.type,
            quantity: body.quantity,
            balanceAfter: SAMPLE_STOCK.quantity + body.quantity,
            note: body.note ?? null,
            by: { id: OFFICE_USER.id, name: 'Purchase' },
            createdAt: '2026-12-04T10:00:00.000Z',
          } satisfies StockMovementDto,
        };
      },
    } as Partial<StocksPublicContract> as StocksPublicContract;

    registerHrAndStocksTools(registry, { hr: fakeHr, stocks: fakeStocks });

    // DESIGNER has attendance=OWN, so org-wide hr_attendance_board is forbidden!
    const designerBoard = await registry.executeCall(
      {
        actor: DESIGNER_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      { id: 'tc1', name: 'hr_attendance_board', rawArguments: '{}' },
    );
    expect(designerBoard.action.status).toBe('FAILED');

    // HR can view attendance board, generate salary draft, and set targets
    const hrBoard = await registry.executeCall(
      {
        actor: HR_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      { id: 'tc2', name: 'hr_attendance_board', rawArguments: '{}' },
    );
    expect(hrBoard.action.status).toBe('SUCCEEDED');

    const hrDraft = await registry.executeCall(
      {
        actor: HR_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 2,
        idempotencyKey: 'r1:0:2',
      },
      {
        id: 'tc3',
        name: 'hr_salary_draft',
        rawArguments: JSON.stringify({ month: '2026-11', action: 'GENERATE' }),
      },
    );
    expect(hrDraft.action.status).toBe('SUCCEEDED');

    // Finalizing salary sheet queues WRITE_APPROVAL
    const hrFinalize = await registry.executeCall(
      {
        actor: HR_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 3,
        idempotencyKey: 'r1:0:3',
      },
      {
        id: 'tc4',
        name: 'hr_salary_finalize',
        rawArguments: JSON.stringify({ month: '2026-11' }),
      },
    );
    expect(hrFinalize.action.status).toBe('PENDING_APPROVAL');
    expect(finalizedMonths).toBe(0);

    // Saving an HR policy queues WRITE_APPROVAL
    const hrPolicySave = await registry.executeCall(
      {
        actor: HR_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 4,
        idempotencyKey: 'r1:0:4',
      },
      {
        id: 'tc5',
        name: 'hr_policy_save',
        rawArguments: JSON.stringify({
          type: 'probation',
          effectiveFrom: '2026-12-01',
          payload: { months: 3, noticeDays: 30 },
        }),
      },
    );
    expect(hrPolicySave.action.status).toBe('PENDING_APPROVAL');
    expect(savedPolicies).toBe(0);

    // OFFICE cannot view salary sheet, CAN record stock IN/OUT immediately, and stock ADJUST (recount) queues WRITE_APPROVAL
    const officeSalary = await registry.executeCall(
      {
        actor: OFFICE_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      {
        id: 'tc6',
        name: 'hr_salary_sheet_get',
        rawArguments: JSON.stringify({ month: '2026-11' }),
      },
    );
    expect(officeSalary.action.status).toBe('FAILED');

    const stockIn = await registry.executeCall(
      {
        actor: OFFICE_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 1,
        idempotencyKey: 'r1:1:1',
      },
      {
        id: 'tc7',
        name: 'stocks_record_movement',
        rawArguments: JSON.stringify({
          itemId: SAMPLE_STOCK.id,
          type: 'IN',
          quantity: 50,
          note: 'Invoice #442',
        }),
      },
    );
    expect(stockIn.action.status).toBe('SUCCEEDED');
    expect(recordedMovements).toBe(1);

    const stockRecount = await registry.executeCall(
      {
        actor: OFFICE_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 2,
        idempotencyKey: 'r1:1:2',
      },
      {
        id: 'tc8',
        name: 'stocks_record_movement',
        rawArguments: JSON.stringify({
          itemId: SAMPLE_STOCK.id,
          type: 'ADJUST',
          quantity: 165,
          note: 'Monthly physical count',
        }),
      },
    );
    expect(stockRecount.action.status).toBe('PENDING_APPROVAL');
    expect(recordedMovements).toBe(1);
  });
});

describe('latest attendance lookup', () => {
  const person = { id: 'staff1', name: 'Test Employee', designation: null };
  const run = async (
    actor: AiActor,
    response: Awaited<ReturnType<HrPublicContract['latestStaffPunch']>>,
  ) => {
    const registry = new ToolRegistry(new FakeAssistantRepository());
    const hr = { latestStaffPunch: async () => response } as Partial<HrPublicContract> as HrPublicContract;
    registerHrAndStocksTools(registry, { hr, stocks: {} as StocksPublicContract });
    return registry.executeCall(
      { actor, runId: 'r', conversationId: 'c', step: 0, callIndex: 0, idempotencyKey: 'r:0:0' },
      { id: 't', name: 'hr_attendance_latest', rawArguments: JSON.stringify({ employee: person.name }) },
    );
  };

  it('reports the last recorded check-in without a dashboard date window or invented checkout', async () => {
    const result = await run(HR_USER, {
      matches: [person],
      punch: { date: '2025-01-02', inAt: '2025-01-02T04:30:00Z', outAt: null, method: 'GPS' },
    });
    expect(result.llmPayload['data']).toMatchObject({
      status: 'FOUND',
      latestAttendance: { checkInLocal: '2025-01-02 10:00 AM', checkOutLocal: null, attendanceSpanMinutes: null },
    });
  });

  it('distinguishes ambiguous names, unmatched employees and missing punches', async () => {
    const ambiguous = await run(HR_USER, { matches: [person, { ...person, id: 'staff2' }], punch: null });
    expect(ambiguous.llmPayload['data']).toMatchObject({ status: 'AMBIGUOUS' });
    const absent = await run(HR_USER, { matches: [person], punch: null });
    expect(absent.llmPayload['data']).toMatchObject({ status: 'NO_RECORDED_PUNCH' });
    const unknown = await run(HR_USER, { matches: [], punch: null });
    expect(unknown.llmPayload['data']).toMatchObject({ status: 'NOT_FOUND' });
  });

  it('blocks callers with own attendance access', async () => {
    const result = await run(DESIGNER_USER, { matches: [person], punch: null });
    expect(result.action.status).toBe('FAILED');
  });
});
