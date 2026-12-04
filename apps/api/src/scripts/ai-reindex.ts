import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { buildContainers } from '@/container.js';

/**
 * Idempotent, cursor-paginated CLI backfill for hybrid RAG (`ai_knowledge_chunks`):
 *   pnpm --filter @vastu/api ai:reindex
 */
async function main(): Promise<void> {
  await mongoose.connect(env.MONGO_URI);
  const { assistant } = buildContainers();
  const summary = await assistant.reindexAll();

  console.warn(
    `ai:reindex complete — indexed=${summary.indexed}, skippedUnchanged=${summary.skippedUnchanged}, pruned=${summary.pruned}, failed=${summary.failed}`,
  );
  if (summary.failed > 0) {
    for (const f of summary.failures) {
      console.error(`  [${f.sourceType}:${f.entityId}] ${f.message}`);
    }
  }
  await mongoose.disconnect();
  if (summary.failed > 0) {
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error('ai:reindex failed:', err);
  process.exit(1);
});
