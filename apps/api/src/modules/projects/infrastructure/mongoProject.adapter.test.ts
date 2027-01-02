import { afterEach, expect, it, vi } from 'vitest';
import { createProjectBodySchema, updateProjectBodySchema } from '@vastu/contracts';
import { ProjectModel } from './project.schema.js';
import { MongoProjectRepository } from './mongoProject.adapter.js';

afterEach(() => { vi.restoreAllMocks(); });

it('preserves leading zeros, trims whitespace and allows clearing the order number', () => {
  const body = { customerId: 'c', name: 'Kitchen', orderNumber: '  0007-a ' };
  expect(createProjectBodySchema.parse(body).orderNumber).toBe('0007-a');
  expect(updateProjectBodySchema.safeParse({ orderNumber: '   ' }).success).toBe(false);
  expect(updateProjectBodySchema.parse({ orderNumber: null }).orderNumber).toBeNull();
});

it('declares a case-insensitive unique index only for numbered orders', () => {
  const index = ProjectModel.schema.indexes().find(([keys]) => keys['orderNumber'] === 1);
  expect(index?.[1]).toMatchObject({
    unique: true,
    partialFilterExpression: { orderNumber: { $type: 'string' } },
    collation: { strength: 2 },
  });
});

it('returns a clear conflict when a number is already taken', async () => {
  vi.spyOn(ProjectModel, 'findByIdAndUpdate').mockRejectedValueOnce({
    code: 11000, keyPattern: { orderNumber: 1 },
  });
  await expect(new MongoProjectRepository().update('0123456789abcdef01234567', {
    orderNumber: '0007-A',
  })).rejects.toThrow(/order number is already used/);
});
