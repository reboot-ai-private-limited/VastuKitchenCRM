import { escapeRegex } from '@/shared/db/mongoErrors.js';
import type { MovementFilter } from '../domain/listFilter.js';

/** The Mongo conditions of a `MovementFilter`, for receipts (`poId`) and deliveries (`soId`). */
export function movementConditions(f: MovementFilter, orderField: 'poId' | 'soId'): Record<string, unknown>[] {
  const all: Record<string, unknown>[] = [];
  if (f.orderIds) all.push({ [orderField]: { $in: f.orderIds } });
  if (f.variantId) all.push({ 'lines.variantId': f.variantId });
  if (f.from || f.to) {
    const range = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lt: f.to } : {}) };
    all.push({ $or: [{ doneAt: range }, { doneAt: null, createdAt: range }] });
  }
  if (f.match) {
    all.push({
      $or: [
        { number: new RegExp(escapeRegex(f.match.text), 'i') },
        { [orderField]: { $in: f.match.orderIds } },
        { 'lines.variantId': { $in: f.match.variantIds } },
      ],
    });
  }
  return all;
}
