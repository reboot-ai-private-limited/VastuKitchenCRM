import {
  MATERIAL_NEEDS,
  OPS_AT_RISK_DAYS,
  OPS_ITEMS,
  OPS_STAGES,
  type OpsHealth,
  type OpsItemKey,
  type OpsStageKey,
} from '@vastu/contracts';
import type { OpsItem, OpsRecord, OpsStage } from './ops.entity.js';

/**
 * The pure rules of the operations flow. No I/O: every use case loads the record, applies one of
 * these, then saves.
 *
 *   FINAL_ESTIMATE → PRODUCTION_LISTS ─┬─(cut list + hardware BOQ)→ MATERIAL ─┐
 *                     └──────────(all four lists)────────────┴→ FACTORY → PAYMENT → DISPATCH
 *                                                                     → INSTALLATION → HANDOVER
 *
 * PAYMENT can be recorded as soon as the factory is done ("ready for dispatch / ready for
 * payment"); DISPATCH unlocks only once it is.
 */

const itemsFor = (key: OpsStageKey): readonly OpsItemKey[] =>
  key === 'FINAL_ESTIMATE' || key === 'PRODUCTION_LISTS' || key === 'FACTORY' ? OPS_ITEMS[key] : [];

const blankItem = (key: OpsItemKey): OpsItem => ({
  key,
  done: false,
  doneAt: null,
  doneById: null,
  files: [],
});

/** A stage as a job started before it existed would have had it: already done. */
export function legacyDoneStage(key: OpsStageKey, at: Date): OpsStage {
  return {
    key,
    status: 'DONE',
    ownerId: null,
    forecastOn: null,
    forecastChanges: [],
    startedAt: at,
    doneAt: at,
    doneById: null,
    note: null,
    items: itemsFor(key).map((k) => ({
      key: k,
      done: true,
      doneAt: at,
      doneById: null,
      files: [],
    })),
    payment: null,
  };
}

export function newStages(now: Date): OpsStage[] {
  return OPS_STAGES.map((key) => ({
    key,
    status: key === 'FINAL_ESTIMATE' ? 'ACTIVE' : 'LOCKED',
    ownerId: null,
    forecastOn: null,
    forecastChanges: [],
    startedAt: key === 'FINAL_ESTIMATE' ? now : null,
    doneAt: null,
    doneById: null,
    note: null,
    items: itemsFor(key).map(blankItem),
    payment: null,
  }));
}

export function stageOf(record: OpsRecord, key: OpsStageKey): OpsStage {
  const s = record.stages.find((x) => x.key === key);
  if (!s) throw new Error(`Stage ${key} missing on ops record ${record.id}`);
  return s;
}

const done = (r: OpsRecord, key: OpsStageKey) => stageOf(r, key).status === 'DONE';
const itemDone = (r: OpsRecord, stage: OpsStageKey, item: OpsItemKey) =>
  stageOf(r, stage).items.find((i) => i.key === item)?.done ?? false;

/** May this stage be worked on yet (its prerequisites are met)? */
export function isUnlocked(r: OpsRecord, key: OpsStageKey): boolean {
  switch (key) {
    case 'FINAL_ESTIMATE':
      return true;
    case 'PRODUCTION_LISTS':
      return done(r, 'FINAL_ESTIMATE');
    case 'MATERIAL':
      return MATERIAL_NEEDS.every((i) => itemDone(r, 'PRODUCTION_LISTS', i));
    case 'FACTORY':
      return done(r, 'PRODUCTION_LISTS') && done(r, 'MATERIAL');
    case 'PAYMENT':
      return done(r, 'FACTORY');
    case 'DISPATCH':
      return done(r, 'FACTORY') && done(r, 'PAYMENT');
    case 'INSTALLATION':
      return done(r, 'DISPATCH');
    case 'HANDOVER':
      return done(r, 'INSTALLATION');
  }
}

/**
 * Re-derives LOCKED/ACTIVE after a change and stamps `startedAt` on stages that just opened.
 * Returns the keys that became ACTIVE now (so their owners can be told).
 */
export function unlock(r: OpsRecord, now: Date): OpsStageKey[] {
  const opened: OpsStageKey[] = [];
  for (const s of r.stages) {
    if (s.status !== 'LOCKED') continue;
    if (isUnlocked(r, s.key)) {
      s.status = 'ACTIVE';
      s.startedAt ??= now;
      opened.push(s.key);
    }
  }
  return opened;
}

/** Why a stage cannot be marked done yet, or null when it can. */
export function cannotComplete(r: OpsRecord, key: OpsStageKey): string | null {
  const s = stageOf(r, key);
  if (s.status === 'DONE') return 'This stage is already done.';
  if (s.status === 'LOCKED') return 'An earlier stage has to be finished first.';
  const missing = s.items.filter((i) => !i.done);
  if (missing.length > 0) return 'Tick off every item in this stage first.';
  if (key === 'HANDOVER' && r.requirements.some((q) => q.status === 'OPEN'))
    return 'Resolve every additional requirement before handover.';
  return null;
}

/** Factory steps are done in order: a step can be ticked only after the one before it. */
export function cannotTick(
  r: OpsRecord,
  key: OpsStageKey,
  item: OpsItemKey,
  on: boolean,
): string | null {
  const s = stageOf(r, key);
  const idx = s.items.findIndex((i) => i.key === item);
  if (idx < 0) return 'That item does not belong to this stage.';
  if (s.status === 'DONE') return 'This stage is already done.';
  if (s.status === 'LOCKED') return 'An earlier stage has to be finished first.';
  if (key === 'FACTORY') {
    if (on && idx > 0 && !s.items[idx - 1]!.done) return 'Finish the previous step first.';
    if (!on && s.items.slice(idx + 1).some((i) => i.done)) return 'Untick the later steps first.';
  }
  return null;
}

/** On track / at risk / late, from the forecast and the business "today" (`YYYY-MM-DD`). */
export function healthOf(s: OpsStage, today: string): OpsHealth {
  if (s.status === 'DONE') return 'DONE';
  if (!s.forecastOn) return 'NONE';
  if (s.forecastOn < today) return 'LATE';
  return daysBetween(today, s.forecastOn) <= OPS_AT_RISK_DAYS ? 'AT_RISK' : 'ON_TRACK';
}

const RANK: Record<OpsHealth, number> = { DONE: 0, NONE: 1, ON_TRACK: 2, AT_RISK: 3, LATE: 4 };

/** The worst health among stages that are not done. */
export function overallHealth(r: OpsRecord, today: string): OpsHealth {
  let worst: OpsHealth = 'DONE';
  for (const s of r.stages) {
    const h = healthOf(s, today);
    if (RANK[h] > RANK[worst]) worst = h;
  }
  return worst;
}

/** The first stage that is not done (the one the project is "at"), or null when handed over. */
export function currentStage(r: OpsRecord): OpsStage | null {
  return r.stages.find((s) => s.status !== 'DONE') ?? null;
}

/** How many times a forecast was MOVED (setting it the first time is not a slip). */
export const slipsOf = (s: OpsStage): number =>
  s.forecastChanges.filter((c) => c.from !== null).length;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
