'use client';

import { Paperclip, Plus, Receipt } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EXPENSE_CATEGORY_LABELS as CATEGORY, type ExpenseCategory, type ExpenseDto, type ExpensePayMode } from '@vastu/contracts';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useStaffOptions } from '@/lib/api/hr';
import {
  useAddExpense,
  useCancelExpense,
  useDecideExpense,
  useExpenseConfig,
  useExpensePayMode,
  useExpenses,
  usePayExpense,
} from '@/lib/api/hr-expenses';
import { ApiError } from '@/lib/api/client';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { businessDate, formatDay } from '@/lib/format';
import { monthLabel } from '@/lib/hr';
import { rupeesOf } from '@/lib/hr-salary';

const message = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const failed = { onError: (e: unknown) => toast.error(message(e)) };

/** `/hr/expenses`: money people spent for the company, asked back, approved and paid. */
export function ExpensesView() {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const config = useExpenseConfig();
  const inbox = useExpenses('inbox');
  const [adding, setAdding] = useState(false);
  const all = (s: 'salary' | 'leave') => perms.data?.[s].level !== 'NONE' && perms.data?.[s].scope === 'ALL';
  const canViewAll = user?.role === 'ADMIN' || all('salary') || all('leave');
  if (!user) return null;
  const toApprove = inbox.data?.length ?? 0;

  return (
    <PageBody>
      <PageHeader
        title="Expenses"
        description="Ask to be paid back, approve claims, and pay them on any day or with salary."
        actions={
          config.data?.enabled && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add expense
            </Button>
          )
        }
      />
      {config.data && !config.data.enabled && (
        <p className="bg-warning-soft text-warning rounded-xl p-4 text-sm">
          Expense claims are switched off. An Admin can turn them on in Settings, under HR.
        </p>
      )}
      <Tabs defaultValue="mine">
        <TabsList>
          <TabsTrigger value="mine">Mine</TabsTrigger>
          {(toApprove > 0 || canViewAll || user.isLead) && (
            <TabsTrigger value="inbox">To approve {toApprove > 0 && <Badge className="ml-1">{toApprove}</Badge>}</TabsTrigger>
          )}
          {canViewAll && <TabsTrigger value="all">Everyone</TabsTrigger>}
        </TabsList>
        <TabsContent value="mine" className="pt-3">
          <Claims view="mine" />
        </TabsContent>
        <TabsContent value="inbox" className="pt-3">
          <Claims view="inbox" />
        </TabsContent>
        {canViewAll && (
          <TabsContent value="all" className="pt-3">
            <Claims view="all" />
          </TabsContent>
        )}
      </Tabs>
      {adding && config.data && (
        <AddDialog userId={user.id} forOthers={config.data.canAddForOthers} proofAbove={config.data.proofAbove} onClose={() => setAdding(false)} />
      )}
    </PageBody>
  );
}

function Claims({ view }: { view: 'mine' | 'inbox' | 'all' }) {
  const q = useExpenses(view);
  const decide = useDecideExpense();
  const cancel = useCancelExpense();
  const mode = useExpensePayMode();
  const [paying, setPaying] = useState<ExpenseDto | null>(null);
  if (q.isPending) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.data.length === 0) return <EmptyState icon={Receipt} title={view === 'inbox' ? 'Nothing to approve' : 'No expense claims'} />;

  return (
    <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            {view !== 'mine' && <TableHead>Person</TableHead>}
            <TableHead>Expense</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-px" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data.map((c) => (
            <TableRow key={c.id}>
              {view !== 'mine' && <TableCell className="font-medium">{c.name}</TableCell>}
              <TableCell>
                <span className="font-medium">
                  {CATEGORY[c.category]} · {formatDay(c.date)}
                </span>
                <span className="text-muted-foreground block max-w-sm text-xs">{c.note}</span>
                {c.proofs.map((p) => (
                  <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="mr-3 inline-flex items-center gap-1 text-xs underline">
                    <Paperclip className="size-3" aria-hidden /> {p.name}
                  </a>
                ))}
              </TableCell>
              <TableCell className="tabular text-right font-semibold">{rupeesOf(c.amount)}</TableCell>
              <TableCell>
                <Status c={c} />
                {c.decisionNote && <span className="text-muted-foreground mt-1 block text-xs">{c.decisionNote}</span>}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  {c.canDecide && (
                    <>
                      <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: c.id, decision: 'APPROVED', note: null }, failed)}>
                        Approve
                      </Button>
                      <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: c.id, decision: 'REJECTED', note: null }, failed)}>
                        Reject
                      </Button>
                    </>
                  )}
                  {c.canPay && (
                    <>
                      <Select value={c.payMode} onValueChange={(v) => mode.mutate({ id: c.id, payMode: v as ExpensePayMode }, failed)}>
                        <SelectTrigger size="sm" className="w-40" aria-label="How it is paid">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SEPARATE">Pay separately</SelectItem>
                          <SelectItem value="SALARY">With salary</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button size="sm" variant="outline" onClick={() => setPaying(c)}>
                        Pay now
                      </Button>
                    </>
                  )}
                  {c.canCancel && (
                    <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(c.id, failed)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {paying && <PayDialog claim={paying} onClose={() => setPaying(null)} />}
    </div>
  );
}

function Status({ c }: { c: ExpenseDto }) {
  if (c.paid)
    return (
      <>
        <Badge>Paid</Badge>
        <span className="text-muted-foreground mt-1 block text-xs">
          {formatDay(c.paid.on)}
          {c.paid.via === 'PAYSLIP' ? ' · with salary' : ''}
          {c.paid.reference ? ` · ${c.paid.reference}` : ''}
        </span>
      </>
    );
  if (c.status === 'PENDING') return <Badge variant="secondary">Waiting for approval</Badge>;
  if (c.status === 'REJECTED') return <Badge variant="destructive">Rejected</Badge>;
  if (c.status === 'CANCELLED') return <Badge variant="outline">Cancelled</Badge>;
  return (
    <>
      <Badge variant="outline">Approved, not paid</Badge>
      <span className="text-muted-foreground mt-1 block text-xs">
        {c.payslipMonth ? `On the ${monthLabel(c.payslipMonth)} payslip` : c.payMode === 'SALARY' ? 'Goes on the next payslip' : 'To be paid separately'}
      </span>
    </>
  );
}

function AddDialog({ userId, forOthers, proofAbove, onClose }: { userId: string; forOthers: boolean; proofAbove: number; onClose: () => void }) {
  const add = useAddExpense();
  const people = useStaffOptions(forOthers);
  const [workersOnly, setWorkersOnly] = useState(false);
  const [who, setWho] = useState(userId);
  const [date, setDate] = useState(businessDate());
  const [category, setCategory] = useState<ExpenseCategory>('TRAVEL');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!who) return toast.error('Choose a person first.');
    add.mutate(
      { ...(who === userId ? {} : { userId: who }), date, category, amount: Number(amount), note: note.trim(), files },
      { onSuccess: () => (toast.success('Expense added'), onClose()), ...failed },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add expense</DialogTitle>
            <DialogDescription>
              {forOthers ? 'A claim you add for someone else is approved at once.' : 'It goes to your team lead or HR for approval.'}
            </DialogDescription>
          </DialogHeader>
          {forOthers && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Who spent it</Label>
                <Label><input type="checkbox" checked={workersOnly} onChange={(e) => {
                  setWorkersOnly(e.target.checked);
                  setWho(e.target.checked ? '' : userId);
                }} /> Workers only</Label>
              </div>
              <Select value={who} onValueChange={setWho}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Choose a person" />
                </SelectTrigger>
                <SelectContent>
                  {!workersOnly && <SelectItem value={userId}>Me</SelectItem>}
                  {people.data?.items
                    .filter((p) => p.id !== userId && (!workersOnly || p.role === 'WORKER'))
                    .map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}{p.role === 'WORKER' && ' · Worker'}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="exp-date">Date spent</Label>
              <Input id="exp-date" type="date" required max={businessDate()} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-amount">Amount (₹)</Label>
              <Input id="exp-amount" type="number" required min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Kind</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as ExpenseCategory)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CATEGORY).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="exp-note">What it was for</Label>
            <Textarea id="exp-note" required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="exp-proof">
              Proof, photo or PDF ({proofAbove > 0 ? `needed above ₹${proofAbove}` : 'optional'}, up to 3)
            </Label>
            <Input id="exp-proof" type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 3))} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || !who}>
              {add.isPending ? 'Saving…' : 'Add expense'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({ claim, onClose }: { claim: ExpenseDto; onClose: () => void }) {
  const pay = usePayExpense();
  const [paidOn, setPaidOn] = useState(businessDate());
  const [reference, setReference] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Pay {rupeesOf(claim.amount)} to {claim.name}
          </DialogTitle>
          <DialogDescription>This records a payment you made; it does not move money. It then stays off the payslip.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="exp-paid-on">Paid on</Label>
          <Input id="exp-paid-on" type="date" max={businessDate()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="exp-ref">Reference (optional)</Label>
          <Input id="exp-ref" maxLength={100} placeholder="UPI or bank reference" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pay.isPending || !paidOn}
            onClick={() =>
              pay.mutate({ id: claim.id, paidOn, reference: reference.trim() || null }, { onSuccess: () => (toast.success('Marked paid'), onClose()), ...failed })
            }
          >
            Mark paid
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
