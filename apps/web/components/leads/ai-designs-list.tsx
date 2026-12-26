'use client';

import type { AiDesignDto } from '@vastu/contracts';
import { Download, Send, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAiDesigns, useDeleteAiDesign } from '@/lib/api/ai-designs';
import { useProductTypes } from '@/lib/api/product-types';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { SendDesignDialog } from './send-design-dialog';

export function AiDesignsList({ leadId, leadPhone }: { leadId: string; leadPhone: string }) {
  const [sending, setSending] = useState<AiDesignDto | null>(null);
  const designs = useAiDesigns(leadId);
  const remove = useDeleteAiDesign(leadId);
  const types = useProductTypes();
  const { user } = useAuth();

  if (designs.isError) return <ErrorState error={designs.error} onRetry={() => designs.refetch()} />;
  if (designs.isPending) return <Skeleton className="m-4 h-40" />;
  if (designs.data.length === 0)
    return (
      <EmptyState icon={Sparkles} title="No saved designs" description="Use Create design to make concept pictures." />
    );
  return (
    <>
    <ul className="grid gap-4 p-4 sm:grid-cols-2">
      {designs.data.map((d) => (
        <li key={d.id} className="overflow-hidden rounded-xl border">
          <a href={d.url} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.url} alt="Concept design" className="aspect-4/3 w-full object-cover" />
          </a>
          <div className="space-y-2 px-3 pt-3">
            {d.sentAt && (
              <p className="text-success text-xs">
                Sent {formatDate(d.sentAt)} to {d.sentTo}
                {d.sentByName && ` by ${d.sentByName}`}
              </p>
            )}
            <Button size="sm" variant="outline" disabled={!d.sendable || (!leadPhone && user?.role !== 'ADMIN')} onClick={() => setSending(d)}>
              <Send /> Send on WhatsApp
            </Button>
            {!d.sendable ? (
              <p className="text-muted-foreground text-xs">WhatsApp sending is not set up.</p>
            ) : (
              !leadPhone && user?.role !== 'ADMIN' && <p className="text-muted-foreground text-xs">This lead has no phone number.</p>
            )}
          </div>
          <div className="flex items-start justify-between gap-2 p-3">
            <div className="min-w-0 text-xs">
              <p className="truncate font-medium">
                {[types.label(d.choices.productType), d.choices.colour, d.choices.finish]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="text-muted-foreground">
                {d.createdByName} · {formatDate(d.createdAt)} · Concept, not to scale
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button variant="ghost" size="icon-sm" asChild>
                <a href={d.downloadUrl} aria-label="Download">
                  <Download />
                </a>
              </Button>
              {(user?.role === 'ADMIN' || user?.id === d.createdById) && (
                <ConfirmButton
                  title="Delete this design?"
                  confirmLabel="Delete"
                  onConfirm={() =>
                    remove.mutate(d.id, {
                      onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not delete'),
                    })
                  }
                >
                  <Button variant="ghost" size="icon-sm" aria-label="Delete">
                    <Trash2 />
                  </Button>
                </ConfirmButton>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
      {sending && <SendDesignDialog leadId={leadId} leadPhone={leadPhone} design={sending} onClose={() => setSending(null)} />}
    </>
  );
}
