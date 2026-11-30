import type { OpsHealth } from '@vastu/contracts';
import { StatusBadge } from '@/components/common/status-badge';
import { HEALTH_META } from '@/lib/operations';

/** On track / At risk / Late, plus "moved N×" when the date has slipped. */
export function HealthChip({ health, slips = 0 }: { health: OpsHealth; slips?: number }) {
  const meta = HEALTH_META[health];
  return (
    <span className="inline-flex items-center gap-1">
      <StatusBadge kind="tone" tone={meta.tone} label={meta.label} />
      {slips > 0 && (
        <StatusBadge
          kind="tone"
          tone={slips > 1 ? 'danger' : 'warning'}
          label={`Moved ${slips}×`}
        />
      )}
    </span>
  );
}
