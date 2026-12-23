'use client';

import { Mail, Send } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import type { PayslipEmailsDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { usePayslipEmails, useSendPayslipEmails } from '@/lib/api/hr-payroll';
import { formatDate } from '@/lib/format';

type Status = PayslipEmailsDto['rows'][number]['status'];

const LABEL: Record<Status, { text: string; variant: 'secondary' | 'default' | 'outline' | 'destructive' }> = {
  NOT_SENT: { text: 'Not sent', variant: 'outline' },
  CANCELLED: { text: 'Not sent', variant: 'outline' },
  QUEUED: { text: 'Waiting to send', variant: 'secondary' },
  SENDING: { text: 'Sending', variant: 'secondary' },
  SENT: { text: 'Sent', variant: 'default' },
  FAILED: { text: 'Email not sent', variant: 'destructive' },
  NO_EMAIL: { text: 'Email not sent', variant: 'destructive' },
};
const busy = (s: Status) => s === 'QUEUED' || s === 'SENDING';

/** Each finalized payslip goes out by email by itself; here HR sees which did not and sends them. */
export function PayslipEmails({ runId, canEdit }: { runId: string; canEdit: boolean }) {
  const q = usePayslipEmails(runId);
  const send = useSendPayslipEmails(runId);
  if (!q.data || q.data.rows.length === 0) return null;
  const { rows, configured } = q.data;
  const unsent = rows.filter((r) => r.status !== 'SENT' && !busy(r.status));
  const sent = rows.filter((r) => r.status === 'SENT').length;
  const go = (userIds?: string[]) =>
    send.mutate(userIds, {
      onSuccess: () => toast.success('Sending'),
      onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
    });

  return (
    <section className="bg-card shadow-card rounded-xl border">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <Mail className="text-muted-foreground size-4" aria-hidden />
        <h2 className="font-semibold">Payslip emails</h2>
        <span className="text-muted-foreground text-sm">
          {sent} of {rows.length} sent
        </span>
        <span className="flex-1" />
        {canEdit && configured && unsent.length > 0 && (
          <Button size="sm" variant="outline" disabled={send.isPending} onClick={() => go()}>
            <Send /> Send all not sent ({unsent.length})
          </Button>
        )}
      </div>
      {!configured && (
        <p className="text-warning px-4 pb-3 text-sm">Email is not set up on the server, so payslips are not being emailed.</p>
      )}
      <div className="max-h-96 overflow-auto border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.userId}>
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell className="text-muted-foreground">
                  {r.status === 'NO_EMAIL' ? (
                    <Link className="underline" href={`/hr/employees/${r.userId}`}>
                      Add their email
                    </Link>
                  ) : (
                    (r.to ?? '—')
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={LABEL[r.status].variant}>{LABEL[r.status].text}</Badge>
                  {r.sentAt && r.status === 'SENT' && <span className="text-muted-foreground ml-2 text-xs">{formatDate(r.sentAt)}</span>}
                  {r.error && r.status !== 'SENT' && <span className="text-muted-foreground mt-1 block max-w-sm text-xs">{r.error}</span>}
                </TableCell>
                <TableCell>
                  {canEdit && configured && !busy(r.status) && (
                    <Button size="sm" variant="ghost" disabled={send.isPending} onClick={() => go([r.userId])}>
                      {r.status === 'SENT' ? 'Send again' : 'Send'}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
