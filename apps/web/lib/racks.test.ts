import type { RackLocationDto } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { holds, isEmpty, rackTree } from './racks';

const loc = (id: string, parentId: string | null, codes: string[] = []): RackLocationDto => ({
  id,
  parentId,
  name: id,
  path: id,
  quality: false,
  archived: false,
  items: codes.map((code) => ({ productId: code, variantId: code, code, label: code, unit: null, image: null, quantity: 1, reserved: 0 })),
});

describe('rack tree', () => {
  const tree = rackTree([loc('rack', null), loc('shelf', 'rack'), loc('bin', 'shelf', ['H-1']), loc('spare', null)]);

  it('nests locations to any depth', () => {
    expect(tree.map((n) => n.id)).toEqual(['rack', 'spare']);
    expect(tree[0]!.children[0]!.children[0]!.id).toBe('bin');
  });

  it('finds what is held deep inside, and knows what is empty', () => {
    expect(holds(tree[0]!, 'h-1')).toBe(true);
    expect(holds(tree[1]!, 'h-1')).toBe(false);
    expect(isEmpty(tree[0]!)).toBe(false);
    expect(isEmpty(tree[1]!)).toBe(true);
  });
});
