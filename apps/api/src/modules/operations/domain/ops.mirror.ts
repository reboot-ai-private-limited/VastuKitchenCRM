import type { OpsRecord, OpsStage } from './ops.entity.js';
import { isUnlocked } from './ops.rules.js';

/** One locked to-do, as far as Production cares. */
export interface MirroredTodo {
  key: string;
  done: boolean;
  dueOn: string | null;
}

/** Stages that are one to-do each; the others have items, one to-do per item. */
const STAGE_TODO: Partial<Record<OpsStage['key'], string>> = {
  MATERIAL: 'MATERIAL',
  PAYMENT: 'PAYMENT',
  DISPATCH: 'DISPATCH',
  INSTALLATION: 'INSTALLATION',
  HANDOVER: 'HANDOVER',
};
/** Never assumed done when the to-do is missing: they release people and close the project. */
const MUST_EXIST = ['PAYMENT', 'HANDOVER'];

/**
 * Makes the stages say what the to-dos say. A to-do left out of the master list counts as done,
 * except payment and handover. A stage's forecast is its earliest open due date.
 */
export function mirrorTodos(record: OpsRecord, todos: MirroredTodo[], now: Date): void {
  const byKey = new Map(todos.map((t) => [t.key, t]));
  const done = (key: string) => byKey.get(key)?.done ?? !MUST_EXIST.includes(key);

  for (const stage of record.stages) {
    for (const item of stage.items) {
      item.done = done(item.key);
      item.doneAt = item.done ? (item.doneAt ?? now) : null;
    }
    const keys = stage.items.length > 0 ? stage.items.map((i) => i.key) : [STAGE_TODO[stage.key]!];
    const finished = keys.every(done);
    stage.forecastOn =
      keys
        .map((k) => byKey.get(k))
        .flatMap((t) => (t && !t.done && t.dueOn ? [t.dueOn] : []))
        .sort()[0] ?? (finished ? stage.forecastOn : null);
    stage.status = finished ? 'DONE' : 'LOCKED';
    stage.doneAt = finished ? (stage.doneAt ?? now) : null;
  }
  for (const stage of record.stages) {
    if (stage.status !== 'LOCKED' || !isUnlocked(record, stage.key)) continue;
    stage.status = 'ACTIVE';
    stage.startedAt ??= now;
  }
}

/** The other direction, once: what a hand-run record has finished, one entry per to-do. */
export function snapshotOf(record: OpsRecord) {
  // Older records started at the lists: their estimate was already behind them.
  const estimated = record.stages.some((s) => s.key === 'FINAL_ESTIMATE')
    ? []
    : [{ key: 'FINAL_BOQ', done: true, dueOn: null, files: [] }];
  const stages = record.stages.flatMap((stage) => {
    const entries =
      stage.items.length > 0
        ? stage.items.map((i) => ({ key: i.key as string, done: i.done, files: i.files }))
        : [{ key: STAGE_TODO[stage.key]!, done: stage.status === 'DONE', files: [] }];
    return entries.map((e) => ({
      key: e.key,
      done: e.done,
      dueOn: e.done ? null : stage.forecastOn,
      files: e.files.map((f) => ({
        publicId: f.publicId,
        fileName: f.fileName ?? 'file',
        resourceType: f.resourceType === 'image' ? ('image' as const) : ('raw' as const),
      })),
    }));
  });
  return [...estimated, ...stages];
}
