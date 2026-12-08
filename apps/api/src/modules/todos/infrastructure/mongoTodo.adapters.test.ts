import { describe, expect, it } from 'vitest';
import { toSystem } from './mongoTodo.adapters.js';
import { TodoModel } from './todo.schemas.js';

const system = {
  key: 'DESIGN_APPROVED',
  team: 'DESIGNER',
  waitsFor: [],
  dueFrom: 'OPEN',
  assign: 'TEAM',
};
const read = (extra: object) => toSystem(new TodoModel({ system: { ...system, ...extra } }).system!);

describe('reading a locked to-do', () => {
  it('keeps its status and its own list of statuses', () => {
    expect(read({ status: 'In design', statuses: ['A', 'B'] })).toMatchObject({
      status: 'In design',
      statuses: ['A', 'B'],
    });
  });

  it('leaves the list out when none was saved, so the usual design steps apply', () => {
    expect(read({}).statuses).toBeUndefined();
  });
});
