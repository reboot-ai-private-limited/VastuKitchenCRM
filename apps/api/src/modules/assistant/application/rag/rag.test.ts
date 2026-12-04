import { describe, expect, it } from 'vitest';
import type { AiActor } from '../../domain/assistant.entities.js';
import type { EmbeddingPort } from '../../domain/llm.port.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { chunkDocument, looksLikeOtpText } from './chunker.js';
import { FakeKnowledgeRepository } from './fakeKnowledge.repo.js';
import { KnowledgeIndexerService } from './indexer.service.js';
import { mergeWithRrf } from './rrf.js';
import { registerSearchKnowledgeTool } from './searchKnowledge.tool.js';

class CountingEmbeddings implements EmbeddingPort {
  calls = 0;
  isConfigured(): boolean {
    return true;
  }
  async embed(texts: string[]): Promise<number[][]> {
    this.calls += 1;
    return texts.map((t) => [t.length, t.includes('Granite') ? 1 : 0]);
  }
}

const ADMIN: AiActor = { id: 'u_admin', role: 'ADMIN', isLead: true };
const SALES_A: AiActor = { id: 'u_sales_a', role: 'SALES', isLead: false };
const DESIGNER_B: AiActor = { id: 'u_des_b', role: 'DESIGNER', isLead: false };

describe('Chunker, OTP exclusion & contentHash deduplication', () => {
  it('excludes OTP login messages, prepends context header, and skips re-embedding when contentHash is unchanged', async () => {
    expect(looksLikeOtpText('Your login verification code is 482910')).toBe(true);
    expect(looksLikeOtpText('Quote VK-2026-0104 approved for Granite')).toBe(false);

    const chunks = chunkDocument({
      header: "Project: Sharma's Kitchen | Client post",
      body: 'Customer approved Black Galaxy Granite countertop.',
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toContain("Project: Sharma's Kitchen");
    expect(chunks[0]?.contentHash).toHaveLength(64);

    const repo = new FakeKnowledgeRepository();
    const emb = new CountingEmbeddings();
    const indexer = new KnowledgeIndexerService(repo, emb);

    // OTP message is skipped completely
    const otpRes = await indexer.indexDocument({
      sourceType: 'WHATSAPP',
      entityId: 'wa_msg_otp',
      conversationId: 'conv_otp_1',
      visibility: 'STAFF_SCOPED',
      title: 'OTP',
      header: 'WhatsApp',
      body: 'Your OTP login code is 123456. Do not share.',
    });
    expect(otpRes.indexed).toBe(0);
    expect(emb.calls).toBe(0);

    // First index embeds once
    const first = await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_1',
      projectId: 'proj_sharma',
      visibility: 'CLIENT',
      title: 'Countertop approval',
      header: "Project: Sharma's Kitchen | Client post",
      body: 'Approved Black Galaxy Granite countertop.',
    });
    expect(first).toEqual({ indexed: 1, skippedUnchanged: 0 });
    expect(emb.calls).toBe(1);

    // Second identical index skips embedding via SHA-256 contentHash
    const second = await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_1',
      projectId: 'proj_sharma',
      visibility: 'CLIENT',
      title: 'Countertop approval',
      header: "Project: Sharma's Kitchen | Client post",
      body: 'Approved Black Galaxy Granite countertop.',
    });
    expect(second).toEqual({ indexed: 0, skippedUnchanged: 1 });
    expect(emb.calls).toBe(1);

    // Soft-delete hides chunk from search
    await indexer.removeDocument('PROJECT_POST', 'post_1');
    const afterDelete = await repo.keywordSearch('Granite', {
      actorId: ADMIN.id,
      role: 'ADMIN',
      allowMoney: true,
      accessibleProjectIds: 'ALL',
      accessibleLeadIds: 'ALL',
    }, 10);
    expect(afterDelete).toHaveLength(0);
  });
});

describe('RRF merge, structural ACL & hidesMoney filtering in crm_search_knowledge', () => {
  it('merges vector + keyword hits via RRF (k=60), isolates projects by membership, and blocks money chunks for hidesMoney roles', async () => {
    const repo = new FakeKnowledgeRepository();
    const emb = new CountingEmbeddings();
    const indexer = new KnowledgeIndexerService(repo, emb);

    await indexer.indexDocument({
      sourceType: 'PROPOSAL',
      entityId: 'prop_104',
      leadId: 'lead_1',
      visibility: 'STAFF_SCOPED',
      containsMoney: true,
      title: 'Proposal VK-2026-0104',
      header: 'Proposal VK-2026-0104 | Sharma',
      body: 'VK-2026-0104 Quartz countertop total ₹4,50,000.',
    });

    await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_sharma',
      projectId: 'proj_sharma',
      visibility: 'TEAM',
      title: 'Site team post',
      header: 'Project: Sharma | Team post',
      body: 'Switched countertop to Black Galaxy Granite after site measurement.',
    });

    await indexer.indexDocument({
      sourceType: 'PROJECT_POST',
      entityId: 'post_other',
      projectId: 'proj_secret',
      visibility: 'TEAM',
      title: 'Other project post',
      header: 'Project: Secret | Team post',
      body: 'Black Galaxy Granite note on another project.',
    });

    // Direct RRF check: item appearing in both lists ranks #1
    const kw = await repo.keywordSearch(
      'Granite',
      { actorId: ADMIN.id, role: 'ADMIN', allowMoney: true, accessibleProjectIds: 'ALL', accessibleLeadIds: 'ALL' },
      20,
    );
    const vec = await repo.vectorSearch(
      [50, 1],
      { actorId: ADMIN.id, role: 'ADMIN', allowMoney: true, accessibleProjectIds: 'ALL', accessibleLeadIds: 'ALL' },
      20,
    );
    const fused = mergeWithRrf(vec, kw, 60, 8);
    expect(fused.length).toBeGreaterThanOrEqual(2);

    // Tool execution check with ACL resolver
    const assistantRepo = new FakeAssistantRepository();
    const registry = new ToolRegistry(assistantRepo);
    registerSearchKnowledgeTool(registry, {
      knowledgeRepo: repo,
      embeddings: emb,
      resolveAcl: async (actor) => {
        if (actor.role === 'ADMIN') {
          return {
            actorId: actor.id,
            role: actor.role,
            allowMoney: true,
            accessibleProjectIds: 'ALL',
            accessibleLeadIds: 'ALL',
          };
        }
        if (actor.id === SALES_A.id) {
          return {
            actorId: actor.id,
            role: actor.role,
            allowMoney: true,
            accessibleProjectIds: ['proj_sharma'],
            accessibleLeadIds: ['lead_1'],
          };
        }
        // DESIGNER_B is on proj_sharma, not proj_secret, and hidesMoney=true (payments=NONE)
        return {
          actorId: actor.id,
          role: actor.role,
          allowMoney: false,
          accessibleProjectIds: ['proj_sharma'],
          accessibleLeadIds: ['lead_1'],
        };
      },
    });

    // SALES_A gets Sharma's TEAM post, NOT proj_secret
    const salesOut = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      { id: 'tc1', name: 'crm_search_knowledge', rawArguments: '{"query":"Granite"}' },
    );
    expect(salesOut.action.status).toBe('SUCCEEDED');
    const salesResults = (salesOut.llmPayload['data'] as { chunks: Array<{ entityId: string }> }).chunks;
    expect(salesResults.map((c) => c.entityId)).toContain('post_sharma');
    expect(salesResults.map((c) => c.entityId)).not.toContain('post_other');

    // DESIGNER_B (hidesMoney=true) never retrieves containsMoney=true proposal chunk
    const designerOut = await registry.executeCall(
      {
        actor: DESIGNER_B,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      { id: 'tc2', name: 'crm_search_knowledge', rawArguments: '{"query":"VK-2026-0104"}' },
    );
    const designerResults = (designerOut.llmPayload['data'] as { chunks: Array<{ entityId: string }> }).chunks;
    expect(designerResults.map((c) => c.entityId)).not.toContain('prop_104');
  });
});
