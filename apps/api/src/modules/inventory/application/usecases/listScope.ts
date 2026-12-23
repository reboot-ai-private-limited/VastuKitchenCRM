import type { ReturnFiltersDto } from '@vastu/contracts';
import type { MovementFilter, OrderRef } from '../../domain/listFilter.js';
import { namesOf, type ProjectLookup } from './projectLookup.js';
import type { ProductService } from './products.usecases.js';

/** Days are the business's (India), not the server's. `to` includes that whole day. */
export function dayRange(from: string | undefined, to: string | undefined): { from?: Date | undefined; to?: Date | undefined } {
  const day = (d: string) => new Date(`${d}T00:00:00+05:30`);
  return { from: from ? day(from) : undefined, to: to ? new Date(day(to).getTime() + 86_400_000) : undefined };
}

/** Products whose name, code or brand contains the text. */
export async function variantsMatching(products: ProductService, text: string): Promise<string[]> {
  return (await products.catalog(text, 100)).map((v) => v.variantId);
}

interface ScopeDeps {
  products: ProductService;
  projects?: ProjectLookup | undefined;
}
interface ScopeQuery {
  search?: string | undefined;
  partyId?: string | undefined;
  projectId?: string | undefined;
  variantId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/** Turns what was typed and picked into a filter on receipts or deliveries. */
export async function movementScope(d: ScopeDeps, q: ScopeQuery, orders: () => Promise<OrderRef[]>): Promise<MovementFilter> {
  const filter: MovementFilter = { variantId: q.variantId, ...dayRange(q.from, q.to) };
  if (!q.search && !q.partyId && !q.projectId) return filter;
  const refs = await orders();
  if (q.partyId || q.projectId) {
    filter.orderIds = refs.filter((r) => (!q.partyId || r.partyId === q.partyId) && (!q.projectId || r.projectId === q.projectId)).map((r) => r.id);
  }
  if (q.search) {
    const text = q.search.toLowerCase();
    const projects = await namesOf(d.projects, refs.map((r) => r.projectId));
    filter.match = {
      text: q.search,
      orderIds: refs
        .filter((r) => [r.number, r.partyName ?? '', r.projectId ? (projects.get(r.projectId) ?? '') : ''].some((v) => v.toLowerCase().includes(text)))
        .map((r) => r.id),
      variantIds: await variantsMatching(d.products, q.search),
    };
  }
  return filter;
}

/** The dropdown choices: only what really appears in the list. */
export async function filterOptions(
  d: ScopeDeps,
  rows: { partyId: string | null; partyName: string; projectId: string | null; variantIds: string[] }[],
): Promise<ReturnFiltersDto> {
  const projects = await namesOf(d.projects, rows.map((r) => r.projectId));
  const info = await d.products.variantInfo(rows.flatMap((r) => r.variantIds));
  const options = (entries: [string, string][]) => [...new Map(entries)].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    parties: options(rows.flatMap((r): [string, string][] => (r.partyId ? [[r.partyId, r.partyName]] : []))),
    projects: options([...projects]),
    products: options([...info].map(([id, i]): [string, string] => [id, `${i.label} · ${i.code}`])),
  };
}
