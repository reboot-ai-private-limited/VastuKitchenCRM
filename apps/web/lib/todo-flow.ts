import type { MasterTodoDto } from '@vastu/contracts';

/** The master to-do list as a flow: pure layout and editing rules for the card screen. */

type Items = MasterTodoDto[];
export interface Edge {
  from: string;
  to: string;
}

/** Columns left to right: a card sits one column after the latest thing it waits for. */
export function columnsOf(items: Items): Items[] {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const depth = new Map<string, number>();
  const depthOf = (key: string, path = new Set<string>()): number => {
    const known = depth.get(key);
    if (known !== undefined) return known;
    if (path.has(key)) return 0; // a loop is reported by the schema; just do not hang
    path.add(key);
    const deps = (byKey.get(key)?.waitsFor ?? []).filter((k) => byKey.has(k));
    const d = deps.length === 0 ? 0 : 1 + Math.max(...deps.map((k) => depthOf(k, path)));
    path.delete(key);
    depth.set(key, d);
    return d;
  };
  const columns: Items[] = [];
  for (const item of items) (columns[depthOf(item.key)] ??= []).push(item);
  return columns.filter(Boolean);
}

/** The strings worth drawing: a link already implied through another card is left out. */
export function visibleEdges(items: Items): Edge[] {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean =>
    (byKey.get(from)?.waitsFor ?? []).some(
      (k) => k === target || (!seen.has(k) && !!seen.add(k) && reaches(k, target, seen)),
    );
  return items.flatMap((i) =>
    i.waitsFor
      .filter((dep) => byKey.has(dep))
      .filter((dep) => !i.waitsFor.some((other) => other !== dep && reaches(other, dep)))
      .map((dep) => ({ from: dep, to: i.key })),
  );
}

export const newTodo = (key: string, waitsFor: string[]): MasterTodoDto => ({
  key,
  title: 'New to-do',
  team: 'OFFICE',
  waitsFor,
  dueFrom: 'OPEN',
  dueDays: 2,
  assign: 'TEAM',
  personId: null,
  needsFile: false,
  highImpact: false,
  money: false,
  paymentPercent: null,
});

/** A new step between two linked cards. */
export function insertBetween(items: Items, edge: Edge, key: string): Items {
  const at = items.findIndex((i) => i.key === edge.to);
  const next = items.map((i) =>
    i.key === edge.to ? { ...i, waitsFor: i.waitsFor.map((k) => (k === edge.from ? key : k)) } : i,
  );
  next.splice(at, 0, newTodo(key, [edge.from]));
  return next;
}

/** A new step that runs at the same time as `sibling`. */
export const addParallel = (items: Items, sibling: MasterTodoDto, key: string): Items => [
  ...items,
  newTodo(key, [...sibling.waitsFor]),
];

/** A new step after everything that nothing else waits for. */
export function addAtEnd(items: Items, key: string): Items {
  const waited = new Set(items.flatMap((i) => i.waitsFor));
  const last = items.filter((i) => !waited.has(i.key)).map((i) => i.key);
  return [...items, newTodo(key, last)];
}

/** Removing a card joins its neighbours: what waited for it now waits for what it waited for. */
export function removeTodo(items: Items, key: string): Items {
  const gone = items.find((i) => i.key === key);
  if (!gone) return items;
  return items
    .filter((i) => i.key !== key)
    .map((i) =>
      i.waitsFor.includes(key)
        ? {
            ...i,
            waitsFor: [...new Set([...i.waitsFor.filter((k) => k !== key), ...gone.waitsFor])],
          }
        : i,
    );
}

/**
 * Which line each card sits on: that of the card it follows, else the next free one below. So a card
 * pushed later by an insert stays on its line instead of looking replaced.
 */
export function lanesOf(columns: Items[]): Map<string, number> {
  const lanes = new Map<string, number>();
  for (const column of columns) {
    const taken = new Set<number>();
    for (const item of column) {
      let lane = lanes.get(item.waitsFor[0] ?? '') ?? 0;
      while (taken.has(lane)) lane++;
      taken.add(lane);
      lanes.set(item.key, lane);
    }
  }
  return lanes;
}
