'use client';

import { RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useDailyReportPreview, useSendDailyReportTest } from '@/lib/api/daily-report';

/** What the WhatsApp message would say right now, with a send-to-myself button. Super admin only. */
export function DailyReportPanel() {
  const q = useDailyReportPreview();
  const test = useSendDailyReportTest();

  return (
    <section
      aria-labelledby="daily-report-preview"
      className="bg-card shadow-card mt-4 overflow-hidden rounded-xl border"
    >
      <h2
        id="daily-report-preview"
        className="bg-muted/70 border-b px-4 py-2.5 text-sm font-semibold"
      >
        Today’s message so far
      </h2>
      <div className="space-y-3 p-4">
        {q.isPending ? (
          <Skeleton className="h-64 w-full rounded-md" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : (
          <>
            <p className="bg-muted/50 rounded-md p-3 text-sm whitespace-pre-wrap">{q.data.text}</p>
            {q.data.problem && <p className="text-danger text-sm">{q.data.problem}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={test.isPending || !!q.data.problem}
                onClick={() =>
                  test.mutate(undefined, {
                    onSuccess: () => toast.success('Sent to your WhatsApp'),
                    onError: (e) =>
                      toast.error(e instanceof ApiError ? e.message : 'Couldn’t send the message.'),
                  })
                }
              >
                <Send /> {test.isPending ? 'Sending…' : 'Send me a test'}
              </Button>
              <Button variant="outline" disabled={q.isFetching} onClick={() => q.refetch()}>
                <RefreshCw /> Refresh
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
