import { LETTER_PLACEHOLDER_ALIASES, LETTER_PLACEHOLDERS } from '@vastu/contracts';

export { LETTER_PLACEHOLDERS };

const dash = '________';

/** Replace each {{key}}; a missing value becomes a blank to write in, never the word "null". */
export function fillLetter(body: string, values: Record<string, string | null | undefined>): string {
  return body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[LETTER_PLACEHOLDER_ALIASES[k] ?? k]?.trim() || dash);
}

/** Placeholders in a template that no value exists for (a typo would print as a blank). */
export function unknownPlaceholders(body: string): string[] {
  const known = new Set<string>([...LETTER_PLACEHOLDERS, ...Object.keys(LETTER_PLACEHOLDER_ALIASES)]);
  return [...new Set([...body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!))].filter((k) => !known.has(k));
}
