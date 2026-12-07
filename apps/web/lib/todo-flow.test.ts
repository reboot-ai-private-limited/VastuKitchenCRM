import { DEFAULT_TODO_MASTER, todoMasterSchema } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import { addAtEnd, columnsOf, insertBetween, removeTodo, visibleEdges } from './todo-flow';

const items = DEFAULT_TODO_MASTER.items;
const valid = (next: typeof items) =>
  todoMasterSchema.safeParse({ autoCreate: false, items: next }).success;
const waits = (next: typeof items, key: string) => next.find((i) => i.key === key)?.waitsFor;

describe('to-do flow', () => {
  it('stacks cards that can run together', () => {
    const columns = columnsOf(items).map((c) => c.map((i) => i.key));
    expect(columns[2]).toEqual(['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST']);
    expect(columns[0]).toEqual(['DESIGN_APPROVED']);
  });

  it('does not draw a link already implied through another card', () => {
    const edges = visibleEdges(items);
    expect(edges).not.toContainEqual({ from: 'PACKING', to: 'DISPATCH' });
    expect(edges).toContainEqual({ from: 'PAYMENT', to: 'DISPATCH' });
  });

  it('inserts between, appends at the end, and joins neighbours on removal', () => {
    const inserted = insertBetween(items, { from: 'PASTING', to: 'CUTTING' }, 'X');
    expect(waits(inserted, 'X')).toEqual(['PASTING']);
    expect(waits(inserted, 'CUTTING')).toEqual(['X']);
    expect(waits(addAtEnd(items, 'Y'), 'Y')).toEqual(['HANDOVER']);
    const removed = removeTodo(items, 'CUTTING');
    expect(waits(removed, 'EDGE_BINDING')).toEqual(['PASTING']);
    expect([inserted, removed].every(valid)).toBe(true);
  });
});
