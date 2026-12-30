import { useState } from 'react';
import type { EmployeeProfileDto } from '@vastu/contracts';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDebounced } from '@/hooks/use-debounced';
import { useEmployees } from '@/lib/api/hr';
import { useDepartments } from '@/lib/api/hr-departments';
import { useTransferDepartment } from '@/lib/api/hr-lifecycle';
import { businessDate } from '@/lib/format';
import { DEFAULT_EMPLOYEE_FILTERS, ROLE_LABEL } from '@/lib/hr';

export function TransferDialog({ profile, name, onClose }: {
  profile: EmployeeProfileDto;
  name: string;
  onClose: () => void;
}) {
  const departments = useDepartments();
  const transfer = useTransferDepartment(profile.userId);
  const [fromDepartmentId] = useState(profile.departmentId);
  const [departmentId, setDepartmentId] = useState('');
  const [date, setDate] = useState(businessDate());
  const [reason, setReason] = useState('');
  const [manager, setManager] = useState<'keep' | 'change' | 'clear'>('keep');
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const current = departments.data?.find((d) => d.id === fromDepartmentId);
  const choices = departments.data?.filter((d) => d.active && d.id !== fromDepartmentId);
  const selectClass = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (transfer.isPending || (manager === 'change' && !selected)) return;
    transfer.mutate({
      fromDepartmentId, departmentId, date, reason: reason.trim(),
      ...(manager !== 'keep' && { reportingManagerId: manager === 'clear' ? null : selected!.id }),
    }, {
      onSuccess: () => {
        toast.success('Department updated. Transfer recorded in History.');
        onClose();
      },
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !transfer.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Transfer department</DialogTitle>
            <DialogDescription>
              {name} · {current?.name ?? (fromDepartmentId ? 'Current department unavailable' : 'Unassigned')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-dept">New department</Label>
            <select required id="transfer-dept" className={selectClass} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Choose a department</option>
              {choices?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            {departments.isError && <p role="alert">Could not load departments.</p>}
            {choices?.length === 0 && <p className="text-sm">No other active departments available.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-manager">Reporting manager</Label>
            <select id="transfer-manager" className={selectClass} value={manager} onChange={(e) => setManager(e.target.value as typeof manager)}>
              <option value="keep">Keep current assignment{profile.reportingManagerName && ' · ' + profile.reportingManagerName}</option>
              <option value="change">Choose a manager</option>
              <option value="clear">No manager</option>
            </select>
            {manager === 'change' && (selected ? (
              <div className="flex items-center justify-between text-sm">
                {selected.name}
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(null)}>Change</Button>
              </div>
            ) : <ManagerPicker userId={profile.userId} choose={setSelected} />)}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-date">Effective date</Label>
            <Input id="transfer-date" required type="date" min={profile.joiningDate ?? ''} max={businessDate()} value={date} onChange={(e) => setDate(e.target.value)} />
            <p className="text-muted-foreground text-xs">The profile changes immediately. Salary and access stay the same.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-reason">Reason for transfer</Label>
            <Textarea id="transfer-reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {transfer.error && <p role="alert" className="text-danger text-sm">{transfer.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={transfer.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={transfer.isPending || !departmentId || reason.trim().length < 3 || (manager === 'change' && !selected)}>
              {transfer.isPending ? 'Transferring…' : 'Transfer department'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManagerPicker({ userId, choose }: { userId: string; choose: (p: { id: string; name: string }) => void }) {
  const [search, setSearch] = useState('');
  const people = useEmployees({ ...DEFAULT_EMPLOYEE_FILTERS, search: useDebounced(search.trim(), 300), active: true });
  const options = people.data?.items.filter((u) => u.id !== userId);
  return (
    <>
      <Input aria-label="Search managers" placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="max-h-36 overflow-y-auto rounded-md border text-sm">
        {people.isPending && <p className="p-2">Loading…</p>}
        {people.isError && <p role="alert" className="p-2">Could not load employees.</p>}
        {options?.length === 0 && <p className="p-2">No matching employees.</p>}
        {options?.map((u) => (
          <button type="button" key={u.id} className="hover:bg-muted flex w-full justify-between p-2" onClick={() => choose({ id: u.id, name: u.name })}>
            {u.name}<span className="text-muted-foreground">{ROLE_LABEL[u.role]}</span>
          </button>
        ))}
      </div>
    </>
  );
}
