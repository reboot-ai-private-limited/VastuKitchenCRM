import type { ReactNode } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { InventoryTabs } from '@/components/inventory/inventory-tabs';

/** Inventory is one sidebar item; its areas are tabs here. Cosmetic gate: the API refuses everyone else. */
export default function InventoryLayout({ children }: { children: ReactNode }) {
  return (
    <SectionGate section="stocks">
      <div className="space-y-5">
        <InventoryTabs />
        {children}
      </div>
    </SectionGate>
  );
}
