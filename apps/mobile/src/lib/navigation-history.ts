/**
 * Deduplicated step history for multi-section screens (like project detail tabs),
 * so pressing Back walks back one visited view at a time instead of jumping straight to the root.
 */
export function pushStepHistory<T>(history: readonly T[], next: T): T[] {
  if (history.length > 0 && history[history.length - 1] === next) {
    return [...history];
  }
  return [...history.filter((item) => item !== next), next];
}

/** Pops one entry from the step history, keeping at least the initial entry. */
export function popStepHistory<T>(history: readonly T[]): T[] {
  if (history.length <= 1) {
    return [...history];
  }
  return history.slice(0, -1);
}
