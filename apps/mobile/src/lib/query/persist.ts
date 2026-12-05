import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { dehydrate, hydrate } from '@tanstack/react-query';
import { queryClient } from './client';

/**
 * Saves the read cache on the phone so a cold launch shows the last data at once and refreshes it
 * in the background, instead of starting from empty skeletons.
 *
 * Only an allowlist of lists/details is saved. Pay, attendance and user-directory data are left out
 * (the session already refuses to cache salary on the device), and the copy is wiped on sign-out.
 */
const KEY = 'rq.cache.v1';
const MAX_AGE_MS = 24 * 60 * 60_000;
const MAX_BYTES = 2_000_000;
const SAVE_DELAY_MS = 2_000;
const ALLOWED = new Set([
  'dashboard',
  'leads',
  'projects',
  'complaints',
  'todos',
  'notifications',
  'proposals',
  'proposal-templates',
  'customers',
]);

type Saved = { userId: string; savedAt: number; state: ReturnType<typeof dehydrate> };

let userId: string | null = null;
/** Bumped on every sign-out / user change; an async step that started under an older value is stale. */
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

async function save() {
  if (!userId) return;
  const gen = generation;
  try {
    const state = dehydrate(queryClient, {
      shouldDehydrateQuery: (q) => q.state.status === 'success' && ALLOWED.has(String(q.queryKey[0])),
    });
    const raw = JSON.stringify({ userId, savedAt: Date.now(), state } satisfies Saved);
    if (raw.length <= MAX_BYTES && gen === generation) await AsyncStorage.setItem(KEY, raw);
  } catch {
    // The cache is an optimisation only.
  }
}

function scheduleSave() {
  clearTimeout(timer);
  timer = setTimeout(() => void save(), SAVE_DELAY_MS);
}

/** The load already done (or running) for this person in this generation, so it is not repeated. */
let loaded: { id: string; gen: number; done: Promise<void> } | null = null;

/**
 * Loads this person's saved cache (if fresh) and starts saving changes. Call once signed in.
 * Launch calls it before mounting screens and again when the session reports "signed in": the
 * second call shares the first load instead of reading and parsing the saved copy again.
 */
export function startQueryPersistence(id: string): Promise<void> {
  if (loaded && loaded.id === id && loaded.gen === generation) return loaded.done;
  const done = load(id);
  loaded = { id, gen: generation, done };
  return done;
}

async function load(id: string): Promise<void> {
  // A different person than the one the in-memory cache belongs to: nothing of theirs may stay.
  if (userId && userId !== id) {
    generation++;
    queryClient.clear();
  }
  userId = id;
  const gen = generation;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    // Signed out (or switched user) while the read was in flight: do not load into the new state.
    if (gen !== generation || userId !== id) return;
    if (raw) {
      const saved = JSON.parse(raw) as Saved;
      if (saved.userId === id && Date.now() - saved.savedAt < MAX_AGE_MS) hydrate(queryClient, saved.state);
      else await AsyncStorage.removeItem(KEY);
    }
  } catch {
    await AsyncStorage.removeItem(KEY).catch(() => undefined);
  }
  if (started) return;
  started = true;
  queryClient.getQueryCache().subscribe(scheduleSave);
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') {
      clearTimeout(timer);
      void save();
    }
  });
}

/** Sign-out: forget the saved copy so the next person on this phone never sees it. */
export async function clearQueryPersistence(): Promise<void> {
  generation++;
  userId = null;
  clearTimeout(timer);
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}
