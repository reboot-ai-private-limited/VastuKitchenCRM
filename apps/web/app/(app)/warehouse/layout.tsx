import type { ReactNode } from 'react';
import { SectionGate } from '@/components/common/section-gate';

/** Warehouse: its own section of the matrix, or Stocks. Cosmetic gate: the API refuses everyone else. */
export default function WarehouseLayout({ children }: { children: ReactNode }) {
  return <SectionGate section={['warehouse', 'receipts', 'deliveries', 'moves', 'stocks']}>{children}</SectionGate>;
}
