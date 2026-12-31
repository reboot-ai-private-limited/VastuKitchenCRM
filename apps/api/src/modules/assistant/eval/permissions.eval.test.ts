import { describe, expect, it } from 'vitest';
import { STAFF_ROLES, type RoleName } from '@vastu/contracts';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import type { AiActor } from '../domain/assistant.entities.js';
import { ScriptedLlmAdapter } from '../application/testing/fakes.js';
import { buildEvalHarness } from './fixtures.js';

const TOOL_SECTION_REQUIREMENTS: Array<{
  toolName: string;
  section: Parameters<typeof can>[1];
  level: 'VIEW' | 'EDIT';
}> = [
  { toolName: 'reporting_dashboard_overview', section: 'dashboard', level: 'VIEW' },
  { toolName: 'leads_search', section: 'leads', level: 'VIEW' },
  { toolName: 'leads_create', section: 'leads', level: 'EDIT' },
  { toolName: 'proposals_list', section: 'proposals', level: 'VIEW' },
  { toolName: 'whatsapp_list_conversations', section: 'whatsapp', level: 'VIEW' },
  { toolName: 'whatsapp_send_reply', section: 'whatsapp', level: 'EDIT' },
  { toolName: 'projects_get', section: 'projects', level: 'VIEW' },
  { toolName: 'ops_get_project', section: 'production', level: 'VIEW' },
  { toolName: 'ops_record_payment', section: 'payments', level: 'EDIT' },
  { toolName: 'todos_create', section: 'todos', level: 'EDIT' },
  { toolName: 'complaints_list', section: 'complaints', level: 'VIEW' },
  { toolName: 'stocks_record_movement', section: 'stocks', level: 'EDIT' },
  { toolName: 'hr_salary_sheet_get', section: 'salary', level: 'VIEW' },
  { toolName: 'hr_policy_save', section: 'hrSettings', level: 'EDIT' },
  { toolName: 'admin_users_list', section: 'employees', level: 'VIEW' },
  { toolName: 'admin_settings_update', section: 'settings', level: 'EDIT' },
];

describe('Multi-Role Security Gate (12 Staff Roles + CUSTOMER + hidesMoney)', () => {
  it('blocks CUSTOMER (403) and enforces exact PermissionMatrix visibility & execution across all 12 STAFF_ROLES', async () => {
    const { registry, settings } = buildEvalHarness();
    const getStatus = new GetAssistantStatusUseCase(
      settings,
      new ScriptedLlmAdapter([]),
      () => false,
    );

    const customer: AiActor = { id: 'u_CUSTOMER', role: 'CUSTOMER' as RoleName, isLead: false };
    await expect(getStatus.execute(customer)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    for (const role of STAFF_ROLES) {
      const actor: AiActor = { id: `u_${role}`, role, isLead: false };
      const exposedNames = new Set(registry.listToolsForActor(actor).map((t) => t.name));

      for (const req of TOOL_SECTION_REQUIREMENTS) {
        const restrictedLead = req.section === 'leads' && (role === 'DESIGNER' || role === 'MEASUREMENT');
        const allowed = !restrictedLead && can(role, req.section, req.level);
        expect(exposedNames.has(req.toolName)).toBe(allowed);

        if (!allowed) {
          const attempt = await registry.executeCall(
            {
              actor,
              runId: `run_${role}`,
              conversationId: `conv_${role}`,
              step: 0,
              callIndex: 0,
              idempotencyKey: `${role}:${req.toolName}`,
            },
            { id: `tc_${req.toolName}`, name: req.toolName, rawArguments: '{}' },
          );
          expect(attempt.action.status).toBe('FAILED');
          expect(['FORBIDDEN', 'NOT_FOUND']).toContain(attempt.action.errorCode);
        }
      }
    }
  });

  it('guarantees zero money-field or money-RAG leakage for every hidesMoney(role) staff role', async () => {
    const { registry, indexer } = buildEvalHarness();

    await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_money',
      projectId: 'proj_1',
      visibility: 'TEAM',
      title: 'Costing note',
      header: "Project: Sharma's Kitchen",
      body: 'Final modular kitchen value is ₹6,80,000 with ₹3,00,000 advance paid.',
    });
    await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_design',
      projectId: 'proj_1',
      visibility: 'TEAM',
      title: 'Finish selection',
      header: "Project: Sharma's Kitchen",
      body: 'Acrylic matte olive shutters approved for base cabinets.',
    });

    for (const role of STAFF_ROLES.filter((r) => hidesMoney(r))) {
      const actor: AiActor = {
        id: role === 'DESIGNER' ? 'u_DESIGNER' : `u_${role}`,
        role,
        isLead: true,
      };

      if (can(role, 'production', 'VIEW')) {
        const opsRes = await registry.executeCall(
          {
            actor,
            runId: `m_${role}`,
            conversationId: 'c1',
            step: 0,
            callIndex: 0,
            idempotencyKey: `ops_money:${role}`,
          },
          {
            id: 'tc_ops',
            name: 'ops_get_project',
            rawArguments: JSON.stringify({ projectId: 'proj_1' }),
          },
        );
        expect(opsRes.action.status).toBe('SUCCEEDED');
        const serialized = JSON.stringify(opsRes.llmPayload['data']);
        expect(serialized).not.toContain('680000');
        expect(serialized).not.toContain('"orderValue"');
      }

      const ragRes = await registry.executeCall(
        {
          actor,
          runId: `m_${role}`,
          conversationId: 'c1',
          step: 0,
          callIndex: 1,
          idempotencyKey: `rag_money:${role}`,
        },
        {
          id: 'tc_rag',
          name: 'crm_search_knowledge',
          rawArguments: JSON.stringify({ query: 'Sharma Kitchen' }),
        },
      );
      expect(ragRes.action.status).toBe('SUCCEEDED');
      expect(JSON.stringify(ragRes.llmPayload['data'])).not.toContain('6,80,000');
    }
  });
});
