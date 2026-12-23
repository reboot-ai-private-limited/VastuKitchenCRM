import type { WinQuote } from './ports.js';

/**
 * Which quotation belongs to which of the projects opened by one win (`quotes` latest first). One
 * project takes the latest. Several are matched on product types: first quotations made only of a
 * project's types, then any that overlap. None matching at all: the first project takes the latest.
 */
export function matchQuotes(
  projects: ReadonlyArray<{ interestKeys: readonly string[] }>,
  quotes: readonly WinQuote[],
): Array<WinQuote | null> {
  if (projects.length === 1) return [quotes[0] ?? null];
  const picked: Array<WinQuote | null> = projects.map(() => null);
  const used = new Set<string>();
  const passes = [
    (q: WinQuote, keys: readonly string[]) =>
      q.productTypes.length > 0 && q.productTypes.every((t) => keys.includes(t)),
    (q: WinQuote, keys: readonly string[]) => q.productTypes.some((t) => keys.includes(t)),
  ];
  for (const fits of passes) {
    projects.forEach((p, i) => {
      if (picked[i]) return;
      const quote = quotes.find((q) => !used.has(q.id) && fits(q, p.interestKeys));
      if (quote) {
        picked[i] = quote;
        used.add(quote.id);
      }
    });
  }
  if (used.size === 0 && projects.length > 0) picked[0] = quotes[0] ?? null;
  return picked;
}
