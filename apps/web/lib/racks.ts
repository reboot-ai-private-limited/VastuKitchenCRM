import type { RackItemDto, RackLocationDto } from '@vastu/contracts';

export interface RackNode extends RackLocationDto {
  children: RackNode[];
}

/** The locations of one warehouse as the tree set up in Masters, whatever its depth. */
export function rackTree(locations: RackLocationDto[]): RackNode[] {
  const nodes = new Map(locations.map((l) => [l.id, { ...l, children: [] as RackNode[] }]));
  const roots: RackNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export const matches = (item: RackItemDto, needle: string): boolean =>
  `${item.label} ${item.code}`.toLowerCase().includes(needle);

/** Does this location, or anything inside it, hold something matching? Everything does when not searching. */
export const holds = (node: RackNode, needle: string): boolean =>
  !needle || node.items.some((i) => matches(i, needle)) || node.children.some((c) => holds(c, needle));

export const isEmpty = (node: RackNode): boolean => node.items.length === 0 && node.children.every(isEmpty);
