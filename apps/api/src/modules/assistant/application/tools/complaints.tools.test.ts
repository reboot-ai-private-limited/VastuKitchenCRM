import { describe, expect, it } from 'vitest';
import type { ComplaintDto } from '@vastu/contracts';
import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerComplaintsTools } from './complaints.tools.js';

const TECH_ASSIGNED: AiActor = { id: 'u_tech_1', role: 'TECHNICIAN', isLead: false };
const OFFICE_USER: AiActor = { id: 'u_office_1', role: 'OFFICE', isLead: false };

const BASE_COMPLAINT: ComplaintDto = {
  id: 'cmp_1',
  projectId: 'proj_1',
  projectName: "Sharma's Kitchen",
  customer: { id: 'c1', name: 'Anita Sharma' },
  description: 'Soft-close hinge misaligned on tall unit',
  images: [],
  status: 'ASSIGNED',
  raisedBy: { id: OFFICE_USER.id, name: 'Reception' },
  assignedTo: { id: TECH_ASSIGNED.id, name: 'Raju' },
  resolutionNote: null,
  resolutionImages: [],
  createdAt: '2026-12-04T08:00:00.000Z',
  assignedAt: '2026-12-04T08:30:00.000Z',
  resolvedAt: null,
  closedAt: null,
  reopenCount: 0,
  history: [],
  comments: [],
  can: { assign: false, resolve: true, reopen: false, close: false },
};

describe('Complaints tools', () => {
  it('allows technician to resolve assigned complaints, blocks technician from reassigning, and surfaces atomic 409 state conflicts cleanly', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    let currentStatus = BASE_COMPLAINT.status;

    const fakeComplaints = {
      listComplaints: async () => ({
        items: [BASE_COMPLAINT],
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
      }),
      getComplaint: async (_actor, id) => {
        if (id !== 'cmp_1') throw AppError.notFound('Complaint not found.');
        return { ...BASE_COMPLAINT, status: currentStatus };
      },
      assignComplaint: async (actor, id, body) => {
        if (actor.role === 'TECHNICIAN' && !actor.isLead) {
          throw AppError.forbidden('Technicians cannot assign complaints.');
        }
        return {
          ...BASE_COMPLAINT,
          id,
          assignedTo: { id: body.assigneeId, name: 'Raju' },
        };
      },
      resolveComplaint: async (actor, id, body) => {
        if (currentStatus === 'RESOLVED' || currentStatus === 'CLOSED') {
          throw AppError.conflict('Complaint is already resolved.');
        }
        if (actor.role === 'TECHNICIAN' && actor.id !== TECH_ASSIGNED.id) {
          throw AppError.notFound('Complaint not found.');
        }
        currentStatus = 'RESOLVED';
        return {
          ...BASE_COMPLAINT,
          id,
          status: 'RESOLVED',
          resolutionNote: body.note,
        };
      },
      closeComplaint: async (_actor, id) => ({
        ...BASE_COMPLAINT,
        id,
        status: 'CLOSED',
      }),
    } as Partial<ComplaintsPublicContract> as ComplaintsPublicContract;

    registerComplaintsTools(registry, { complaints: fakeComplaints });

    // Technician cannot reassign a ticket -> FORBIDDEN captured in action ledger
    const techAssign = await registry.executeCall(
      {
        actor: TECH_ASSIGNED,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'complaints_assign',
        rawArguments: JSON.stringify({ complaintId: 'cmp_1', assigneeId: 'u_tech_2' }),
      },
    );
    expect(techAssign.action.status).toBe('FAILED');
    expect(techAssign.action.errorCode).toBe('FORBIDDEN');

    // Technician resolves their assigned ticket -> SUCCEEDED
    const resolved = await registry.executeCall(
      {
        actor: TECH_ASSIGNED,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'complaints_resolve',
        rawArguments: JSON.stringify({
          complaintId: 'cmp_1',
          note: 'Adjusted Blum hinge and tested soft-close.',
        }),
      },
    );
    expect(resolved.action.status).toBe('SUCCEEDED');

    // Concurrent/duplicate resolve on an already-RESOLVED ticket -> CONFLICT (409) captured without throwing
    const duplicateResolve = await registry.executeCall(
      {
        actor: TECH_ASSIGNED,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 2,
        idempotencyKey: 'r1:0:2',
      },
      {
        id: 'tc3',
        name: 'complaints_resolve',
        rawArguments: JSON.stringify({
          complaintId: 'cmp_1',
          note: 'Trying again after state changed.',
        }),
      },
    );
    expect(duplicateResolve.action.status).toBe('FAILED');
    expect(duplicateResolve.action.errorCode).toBe('CONFLICT');

    // Closing a complaint queues WRITE_APPROVAL
    const closeAttempt = await registry.executeCall(
      {
        actor: OFFICE_USER,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      {
        id: 'tc4',
        name: 'complaints_close',
        rawArguments: JSON.stringify({ complaintId: 'cmp_1', note: 'Customer confirmed happy' }),
      },
    );
    expect(closeAttempt.action.status).toBe('PENDING_APPROVAL');
  });
});
