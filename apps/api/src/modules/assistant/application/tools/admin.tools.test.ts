import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATRIX,
  type AccessMatrixDto,
  type SettingDto,
  type UserDto,
} from '@vastu/contracts';
import type { AccessPublicContract } from '@/modules/access/access.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsAdminPublicContract } from '@/modules/settings/settings.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ConfirmPendingApprovalUseCase } from '../approvals.usecases.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerAdminTools } from './admin.tools.js';

const SUPER_ADMIN: AiActor = { id: 'u_super', role: 'ADMIN', isLead: true };
const REGULAR_ADMIN: AiActor = { id: 'u_admin_2', role: 'ADMIN', isLead: false };
const HR_USER: AiActor = { id: 'u_hr', role: 'HR', isLead: false };
const SALES_USER: AiActor = { id: 'u_sales', role: 'SALES', isLead: false };

const SAMPLE_DRAFT: UserDto = {
  id: 'u_draft_1',
  name: 'Rohan Das',
  phone: '9876543219',
  role: 'SALES',
  isLead: false,
  designation: null,
  attendanceType: 'GPS',
  employmentType: 'SALARIED',
  payBasis: null,
  weeklyOff: null,
  active: false,
  onboarding: 'DRAFT',
  canLogin: false,
  createdAt: '2026-12-04T09:00:00.000Z',
};

describe('Administration tools (Users, Permissions Matrix & Settings)', () => {
  it('blocks non-Admin/HR from employee/settings tools, enforces HR & Super-Admin hierarchy, and gates user/matrix/settings writes as WRITE_APPROVAL', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    const confirmApproval = new ConfirmPendingApprovalUseCase(repo, registry);
    let matrixSaves = 0;
    let settingsUpdates = 0;

    const fakeIdentity = {
      getUserSummaries: async (ids) =>
        ids.map((id) => ({
          id,
          name: 'Peer Admin',
          phone: '9876543210',
          designation: null,
          role: 'ADMIN',
          active: true,
          isLead: false,
        })),
      createOnboardingDraft: async (actor, body) => ({
        ...SAMPLE_DRAFT,
        name: body.name,
        phone: body.phone,
        ...(actor.role === 'ADMIN' || actor.role === 'HR' ? { fixedSalary: 0 } : {}),
      }),
      updateStaffUser: async (actor, targetId, body) => {
        if (actor.role === 'HR' && (body.role === 'ADMIN' || body.role === 'HR')) {
          throw AppError.forbidden('HR cannot promote staff to ADMIN or HR.');
        }
        if (targetId === 'u_admin_peer' && actor.role === 'ADMIN' && !actor.isLead) {
          throw AppError.forbidden('Only Super Admin can modify another Admin account.');
        }
        return {
          ...SAMPLE_DRAFT,
          id: targetId,
          onboarding: null,
          active: body.active ?? true,
          role: body.role ?? 'SALES',
        };
      },
      listDesignations: async () => [],
    } as Partial<IdentityPublicContract> as IdentityPublicContract;

    const fakeAccess: AccessPublicContract = {
      getMatrix: async () =>
        ({
          matrix: DEFAULT_MATRIX,
          updatedAt: null,
          updatedBy: null,
        }) satisfies AccessMatrixDto,
      saveMatrix: async () => {
        matrixSaves += 1;
        return {
          matrix: DEFAULT_MATRIX,
          updatedAt: '2026-12-04T10:00:00.000Z',
          updatedBy: { id: SUPER_ADMIN.id, name: 'Super Admin' },
        };
      },
    };

    const fakeSettings = {
      listAll: async () => [] as SettingDto[],
      updateValues: async () => {
        settingsUpdates += 1;
        return [] as SettingDto[];
      },
    } as Partial<SettingsAdminPublicContract> as SettingsAdminPublicContract;

    registerAdminTools(registry, {
      identity: fakeIdentity,
      access: fakeAccess,
      settings: fakeSettings,
    });

    // SALES user neither sees admin tools in schema nor can execute them
    expect(
      registry.listToolsForActor(SALES_USER).some((t) => t.name.startsWith('admin_')),
    ).toBe(false);
    const salesDraft = await registry.executeCall(
      {
        actor: SALES_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'admin_onboarding_draft_create',
        rawArguments: JSON.stringify({ name: 'Intruder', phone: '9876543219' }),
      },
    );
    expect(salesDraft.action.status).toBe('FAILED');
    expect(['FORBIDDEN', 'NOT_FOUND']).toContain(salesDraft.action.errorCode);

    // HR can create an onboarding draft immediately (WRITE_STANDARD) but cannot edit settings
    const hrDraft = await registry.executeCall(
      {
        actor: HR_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'admin_onboarding_draft_create',
        rawArguments: JSON.stringify({ name: 'Rohan Das', phone: '9876543219' }),
      },
    );
    expect(hrDraft.action.status).toBe('SUCCEEDED');

    const hrSettingsAttempt = await registry.executeCall(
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
        name: 'admin_settings_update',
        rawArguments: JSON.stringify({ values: { 'leads.stuckDays': 5 } }),
      },
    );
    expect(hrSettingsAttempt.action.status).toBe('FAILED');
    expect(settingsUpdates).toBe(0);

    // Non-Super-Admin trying to deactivate another ADMIN: queues WRITE_APPROVAL, and when confirmed, Super-Admin rule rejects with FORBIDDEN!
    const adminConv = await repo.createConversation({
      userId: REGULAR_ADMIN.id,
      title: 'Admin ops',
    });
    const peerDeactivate = await registry.executeCall(
      {
        actor: REGULAR_ADMIN,
        runId: 'r1',
        conversationId: adminConv.id,
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      {
        id: 'tc4',
        name: 'admin_user_update',
        rawArguments: JSON.stringify({ userId: 'u_admin_peer', active: false }),
      },
    );
    expect(peerDeactivate.action.status).toBe('PENDING_APPROVAL');
    expect(peerDeactivate.pendingApproval?.previewSummary).toBe('Deactivate Peer Admin (ADMIN)');
    await expect(
      confirmApproval.execute(REGULAR_ADMIN, peerDeactivate.pendingApproval!.id),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Super-Admin saving access matrix and settings queues WRITE_APPROVAL
    const matrixCall = await registry.executeCall(
      {
        actor: SUPER_ADMIN,
        runId: 'r1',
        conversationId: 'c_super',
        step: 1,
        callIndex: 1,
        idempotencyKey: 'r1:1:1',
      },
      {
        id: 'tc5',
        name: 'admin_access_matrix_update',
        rawArguments: JSON.stringify({
          role: 'SALES',
          section: 'customers',
          level: 'VIEW',
          scope: 'OWN',
        }),
      },
    );
    expect(matrixCall.action.status).toBe('PENDING_APPROVAL');
    expect(matrixSaves).toBe(0);

    const settingsCall = await registry.executeCall(
      {
        actor: SUPER_ADMIN,
        runId: 'r1',
        conversationId: 'c_super',
        step: 1,
        callIndex: 2,
        idempotencyKey: 'r1:1:2',
      },
      {
        id: 'tc6',
        name: 'admin_settings_update',
        rawArguments: JSON.stringify({ values: { 'leads.stuckDays': 4 } }),
      },
    );
    expect(settingsCall.action.status).toBe('PENDING_APPROVAL');
    expect(settingsUpdates).toBe(0);
  });
});
