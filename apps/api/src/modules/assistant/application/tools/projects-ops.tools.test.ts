import { describe, expect, it } from 'vitest';
import type { OpsProjectDto, PostDto, ProjectDto } from '@vastu/contracts';
import type { OperationsPublicContract } from '@/modules/operations/operations.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerProjectsAndOpsTools } from './projects-ops.tools.js';

const DESIGNER_MEMBER: AiActor = { id: 'u_des_1', role: 'DESIGNER', isLead: false };
const DESIGNER_OUTSIDER: AiActor = { id: 'u_des_2', role: 'DESIGNER', isLead: false };
const ACCOUNTS_USER: AiActor = { id: 'u_acc_1', role: 'ACCOUNTS', isLead: false };

const SAMPLE_PROJECT: ProjectDto = {
  id: 'proj_1',
  name: "Sharma's Kitchen",
  customer: { id: 'c1', name: 'Anita Sharma', phone: '9876543210' },
  leadId: 'l1',
  siteAddress: 'Sevoke Road',
  value: 450000,
  stage: 'DESIGN',
  step: 'DESIGN',
  stepLate: false,
  designStage: 'IN_DESIGN',
  designer: { id: DESIGNER_MEMBER.id, name: 'Priya' },
  members: [],
  myAccess: 'MEMBER',
  createdAt: '2026-12-01T10:00:00.000Z',
  closedAt: null,
};

describe('Projects, Feed & Operations tools', () => {
  it('enforces project membership (404), gates payments:EDIT on ops_record_payment, and queues projects_close as WRITE_APPROVAL', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    let closedCount = 0;
    let recordedPayments = 0;

    const fakeProjects = {
      getProject: async (actor, id) => {
        if (id !== 'proj_1' || actor.id !== DESIGNER_MEMBER.id) {
          throw AppError.notFound('Project not found.');
        }
        return SAMPLE_PROJECT;
      },
      listPosts: async () => ({ items: [] as PostDto[], nextCursor: null }),
      createPost: async (_actor, projectId, body) =>
        ({
          id: 'post_1',
          projectId,
          visibility: body.visibility,
          kind: body.kind,
          text: body.text ?? null,
        }) as PostDto,
      changeDesignStage: async (actor, id, designStage) => {
        if (id !== 'proj_1' || actor.id !== DESIGNER_MEMBER.id) {
          throw AppError.notFound('Project not found.');
        }
        return { ...SAMPLE_PROJECT, designStage };
      },
      closeProject: async () => {
        closedCount += 1;
      },
    } as Partial<ProjectsPublicContract> as ProjectsPublicContract;

    const fakeOps = {
      recordPayment: async () => {
        recordedPayments += 1;
        return { projectId: 'proj_1' } as OpsProjectDto;
      },
    } as Partial<OperationsPublicContract> as OperationsPublicContract;

    registerProjectsAndOpsTools(registry, { projects: fakeProjects, operations: fakeOps });

    // Non-member designer gets NOT_FOUND (404)
    const outsider = await registry.executeCall(
      {
        actor: DESIGNER_OUTSIDER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      { id: 'tc1', name: 'projects_get', rawArguments: JSON.stringify({ projectId: 'proj_1' }) },
    );
    expect(outsider.action.status).toBe('FAILED');
    expect(outsider.action.errorCode).toBe('NOT_FOUND');

    // Member designer reads proj_1, and because DESIGNER has payments=NONE, `value` is stripped!
    const memberRead = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      { id: 'tc2', name: 'projects_get', rawArguments: JSON.stringify({ projectId: 'proj_1' }) },
    );
    expect(memberRead.action.status).toBe('SUCCEEDED');
    const readProject = (memberRead.llmPayload['data'] as { project: Record<string, unknown> }).project;
    expect(readProject['value']).toBeUndefined();

    // Member designer cannot call ops_record_payment (payments:NONE), whereas ACCOUNTS (payments:EDIT) can!
    const designerPay = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 2,
        idempotencyKey: 'r1:0:2',
      },
      {
        id: 'tc3',
        name: 'ops_record_payment',
        rawArguments: JSON.stringify({ projectId: 'proj_1', amount: 100000, mode: 'UPI' }),
      },
    );
    expect(designerPay.action.status).toBe('FAILED');
    expect(recordedPayments).toBe(0);

    const accountsPay = await registry.executeCall(
      {
        actor: ACCOUNTS_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 3,
        idempotencyKey: 'r1:0:3',
      },
      {
        id: 'tc4',
        name: 'ops_record_payment',
        rawArguments: JSON.stringify({ projectId: 'proj_1', amount: 100000, mode: 'UPI' }),
      },
    );
    expect(accountsPay.action.status).toBe('SUCCEEDED');
    expect(recordedPayments).toBe(1);

    // Closing a project queues WRITE_APPROVAL
    const closeCall = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      { id: 'tc5', name: 'projects_close', rawArguments: JSON.stringify({ projectId: 'proj_1' }) },
    );
    expect(closeCall.action.status).toBe('PENDING_APPROVAL');
    expect(closedCount).toBe(0);

    // TEAM feed post executes directly, whereas CLIENT feed post queues WRITE_APPROVAL
    const teamPost = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 1,
        idempotencyKey: 'r1:1:1',
      },
      {
        id: 'tc6',
        name: 'projects_post_update',
        rawArguments: JSON.stringify({
          projectId: 'proj_1',
          text: 'Internal cut-list check complete',
          visibility: 'TEAM',
        }),
      },
    );
    expect(teamPost.action.status).toBe('SUCCEEDED');

    const clientPost = await registry.executeCall(
      {
        actor: DESIGNER_MEMBER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 2,
        idempotencyKey: 'r1:1:2',
      },
      {
        id: 'tc7',
        name: 'projects_post_update',
        rawArguments: JSON.stringify({
          projectId: 'proj_1',
          text: '3D renders shared for your review',
          visibility: 'CLIENT',
        }),
      },
    );
    expect(clientPost.action.status).toBe('PENDING_APPROVAL');
  });
});
