'use client';

import type { OpsProjectDto } from '@vastu/contracts';
import { ClipboardList, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { useRemoveRequirementMedia, useResolveRequirement } from '@/lib/api/operations';
import { shortDate } from '@/lib/operations';
import { cn } from '@/lib/utils';
import { MediaGrid } from './media-grid';
import { opsErrorMessage } from './ops-common';

/** Extra things the site needs, raised by anyone; Handover waits until all are resolved. */
export function Requirements({ job, onRaise }: { job: OpsProjectDto; onRaise: () => void }) {
  const resolve = useResolveRequirement(job.projectId);
  const removeMedia = useRemoveRequirementMedia(job.projectId);
  const canResolve = job.stages.some(
    (s) => (s.key === 'INSTALLATION' || s.key === 'HANDOVER') && s.canAct,
  );
  const handedOver = job.stages.find((s) => s.key === 'HANDOVER')?.status === 'DONE';
  const open = job.requirements.filter((r) => r.status === 'OPEN').length;

  return (
    <section aria-labelledby="req-title" className="bg-card space-y-3 rounded-xl border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="req-title" className="flex flex-wrap items-center gap-2 font-semibold">
            <ClipboardList className="size-4" aria-hidden /> Additional requirements
            {open > 0 && <StatusBadge kind="tone" tone="warning" label={`${open} open`} />}
          </h2>
          <p className="text-muted-foreground text-xs">
            Anything extra the site needs. Handover waits until all are resolved.
          </p>
        </div>
        {!handedOver && (
          <Button size="sm" variant="outline" onClick={onRaise}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {job.requirements.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing raised yet.</p>
      ) : (
        <ul className="space-y-2">
          {job.requirements.map((r) => (
            <li
              key={r.id}
              className={cn(
                'space-y-2 rounded-lg border p-3',
                r.status === 'OPEN' ? 'bg-card' : 'bg-muted/30',
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  {r.text && <p className="text-sm whitespace-pre-wrap">{r.text}</p>}
                  <p className="text-muted-foreground text-xs">
                    {r.raisedBy?.name ?? 'Someone'} · {shortDate(r.raisedAt)}
                  </p>
                </div>
                {r.status === 'RESOLVED' ? (
                  <StatusBadge kind="tone" tone="success" label="Resolved" />
                ) : canResolve ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resolve.isPending}
                    onClick={() =>
                      resolve.mutate(
                        { id: r.id },
                        { onError: (e) => toast.error(opsErrorMessage(e)) },
                      )
                    }
                  >
                    Mark resolved
                  </Button>
                ) : (
                  <StatusBadge kind="tone" tone="warning" label="Open" />
                )}
              </div>
              {r.media.length > 0 && (
                <MediaGrid
                  media={r.media}
                  size="sm"
                  onRemove={(publicId) =>
                    removeMedia.mutate(
                      { requirementId: r.id, publicId },
                      {
                        onSuccess: () => toast.success('File removed'),
                        onError: (e) => toast.error(opsErrorMessage(e)),
                      },
                    )
                  }
                />
              )}
              {r.resolution && (
                <p className="text-muted-foreground text-xs">Resolution: {r.resolution}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
