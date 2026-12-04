import type { KnowledgeChunk } from '../../domain/rag.types.js';

/** Reciprocal Rank Fusion: merges vector & keyword ranked lists with `score = sum(1 / (k + rank + 1))`. */
export function mergeWithRrf(
  vectorHits: KnowledgeChunk[],
  keywordHits: KnowledgeChunk[],
  k = 60,
  topK = 8,
): KnowledgeChunk[] {
  const scores = new Map<string, { chunk: KnowledgeChunk; score: number }>();

  const accumulate = (list: KnowledgeChunk[]) => {
    list.forEach((chunk, index) => {
      const add = 1 / (k + index + 1);
      const existing = scores.get(chunk.id);
      if (existing) {
        existing.score += add;
      } else {
        scores.set(chunk.id, { chunk, score: add });
      }
    });
  };

  accumulate(vectorHits);
  accumulate(keywordHits);

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((entry) => entry.chunk);
}
