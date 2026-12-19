import type { ReactNode } from 'react';
import { SectionGate } from '@/components/common/section-gate';

/** Inventory is a sidebar module: each of its pages is its own item there. Cosmetic gate: the API refuses everyone else. */
export default function InventoryLayout({ children }: { children: ReactNode }) {
  return <SectionGate section="stocks">{children}</SectionGate>;
}
