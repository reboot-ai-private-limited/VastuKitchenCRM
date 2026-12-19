import type { InventoryLevel } from '@vastu/contracts';
import { StatusBadge } from '@/components/common/status-badge';

const TONE = { OK: 'success', LOW: 'warning', OUT: 'danger' } as const;
const LABEL: Record<InventoryLevel, string> = { OK: 'In stock', LOW: 'Low', OUT: 'Out of stock' };

export const LevelBadge = ({ level }: { level: InventoryLevel }) => (
  <StatusBadge kind="tone" tone={TONE[level]} label={LABEL[level]} />
);
