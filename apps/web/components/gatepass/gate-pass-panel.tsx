'use client';

import type { ProjectGatePassDto } from '@vastu/contracts';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useCreateGatePass,
  useMayUseGatePass,
  useNotSending,
  useProjectGatePass,
} from '@/lib/api/gatepass';
import { formatQty } from '@/lib/stocks';
import { failGate, GatePassCard } from './gate-pass-card';

/** Inside the Dispatch to-do: only for the people who handle gate passes. */
export function GatePassSection({ projectId }: { projectId: string }) {
  return useMayUseGatePass() ? <GatePassPanel projectId={projectId} /> : null;
}

/** What is left to send for one project, the passes made, and a new one. */
export function GatePassPanel({ projectId }: { projectId: string }) {
  const q = useProjectGatePass(projectId);
  const [making, setMaking] = useState(false);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-32 w-full rounded-xl" />;
  const gate = q.data;

  return (
    <section aria-label="Gate pass" className="space-y-3 rounded-xl border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Gate pass</h3>
        {gate.released && !making && (
          <Button size="sm" onClick={() => setMaking(true)}>
            <Plus /> Make gate pass
          </Button>
        )}
      </div>
      {gate.blocked && <p className="text-muted-foreground">{gate.blocked}</p>}
      {making ? (
        <NewPass gate={gate} onClose={() => setMaking(false)} />
      ) : (
        gate.lines.length > 0 && <Lines gate={gate} />
      )}
      {gate.passes.map((p) => (
        <GatePassCard
          key={p.id}
          pass={p}
          askEverything={gate.lines.length === 0 && !gate.dispatchDone}
        />
      ))}
      {gate.passes.length === 0 && gate.released && !making && (
        <p className="text-muted-foreground">No gate pass yet.</p>
      )}
    </section>
  );
}

/** The BOQ, with how much of each has left. */
function Lines({ gate }: { gate: ProjectGatePassDto }) {
  const notSending = useNotSending(gate.projectId);
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="text-muted-foreground text-xs">
          <tr className="border-b text-right">
            <th className="py-1 text-left font-medium">Product</th>
            <th className="px-2 font-medium">Total</th>
            <th className="px-2 font-medium">Sent</th>
            <th className="px-2 font-medium">Left</th>
            <th className="pl-2 font-medium">Not sending</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {gate.lines.map((l) => (
            <tr key={l.variantId} className="text-right">
              <td className="py-1.5 text-left">{l.label}</td>
              <td className="px-2">
                {formatQty(l.total)} {l.unit}
              </td>
              <td className="px-2">
                {formatQty(l.sent)}
                {l.waiting > 0 && (
                  <span className="text-warning block text-xs">{formatQty(l.waiting)} waiting</span>
                )}
              </td>
              <td className="px-2 font-medium">{l.notSending ? '—' : formatQty(l.left)}</td>
              <td className="pl-2">
                <input
                  type="checkbox"
                  aria-label={`Not sending ${l.label}`}
                  checked={l.notSending}
                  disabled={
                    notSending.isPending || (!l.notSending && (l.waiting > 0 || l.left === 0))
                  }
                  onChange={(e) =>
                    notSending.mutate(
                      { variantId: l.variantId, notSending: e.target.checked },
                      { onError: (err) => failGate(err, 'Couldn’t save.') },
                    )
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NewPass({ gate, onClose }: { gate: ProjectGatePassDto; onClose: () => void }) {
  const create = useCreateGatePass(gate.projectId);
  const open = gate.lines.filter((l) => !l.notSending && l.left > 0);
  const [now, setNow] = useState<Record<string, string>>({});
  const [others, setOthers] = useState<Array<{ label: string; quantity: string }>>([]);
  const [carrierName, setCarrierName] = useState('');
  const [carrierPhone, setCarrierPhone] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [siteAddress, setSiteAddress] = useState(gate.siteAddress ?? '');
  const [note, setNote] = useState('');

  const items = [
    ...open.flatMap((l) => {
      const quantity = Number(now[l.variantId] ?? 0);
      return quantity > 0 ? [{ variantId: l.variantId, quantity }] : [];
    }),
    ...others.flatMap((o) =>
      o.label.trim() && Number(o.quantity) > 0
        ? [{ label: o.label.trim(), quantity: Number(o.quantity) }]
        : [],
    ),
  ];
  const tooMany = open.some((l) => Number(now[l.variantId] ?? 0) > l.left);
  const other = (at: number, patch: Partial<{ label: string; quantity: string }>) =>
    setOthers((list) => list.map((o, i) => (i === at ? { ...o, ...patch } : o)));

  return (
    <form
      className="bg-muted/60 space-y-3 rounded-lg p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(
          {
            items,
            carrierName: carrierName.trim(),
            ...(carrierPhone.trim() ? { carrierPhone: carrierPhone.trim() } : {}),
            ...(vehicleNo.trim() ? { vehicleNo: vehicleNo.trim() } : {}),
            ...(siteAddress.trim() ? { siteAddress: siteAddress.trim() } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
          {
            onSuccess: () => {
              toast.success('Gate pass made');
              onClose();
            },
            onError: (err) => failGate(err, 'Couldn’t make the gate pass.'),
          },
        );
      }}
    >
      {open.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium">Sending now</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() =>
                setNow(Object.fromEntries(open.map((l) => [l.variantId, String(l.left)])))
              }
            >
              All that is left
            </Button>
          </div>
          {open.map((l) => (
            <label key={l.variantId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{l.label}</span>
              <Input
                type="number"
                min={0}
                max={l.left}
                step="any"
                aria-label={`Sending now: ${l.label}`}
                value={now[l.variantId] ?? ''}
                onChange={(e) => setNow({ ...now, [l.variantId]: e.target.value })}
                className="w-20"
              />
              <span className="text-muted-foreground w-24 shrink-0 text-xs">
                of {formatQty(l.left)} {l.unit}
              </span>
            </label>
          ))}
        </div>
      )}
      {others.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label="What is it?"
            placeholder="e.g. Packed box, shutters"
            value={o.label}
            maxLength={200}
            onChange={(e) => other(i, { label: e.target.value })}
            className="flex-1"
          />
          <Input
            type="number"
            min={0}
            step="any"
            aria-label="How many"
            placeholder="Qty"
            value={o.quantity}
            onChange={(e) => other(i, { quantity: e.target.value })}
            className="w-20"
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Remove item"
            onClick={() => setOthers(others.filter((_, n) => n !== i))}
          >
            <X />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOthers([...others, { label: '', quantity: '1' }])}
      >
        <Plus /> Add other item
      </Button>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          aria-label="Taken by"
          placeholder="Taken by (name)"
          value={carrierName}
          maxLength={120}
          onChange={(e) => setCarrierName(e.target.value)}
        />
        <Input
          aria-label="Phone"
          placeholder="Phone"
          inputMode="tel"
          value={carrierPhone}
          maxLength={20}
          onChange={(e) => setCarrierPhone(e.target.value)}
        />
        <Input
          aria-label="Vehicle number"
          placeholder="Vehicle no."
          value={vehicleNo}
          maxLength={20}
          onChange={(e) => setVehicleNo(e.target.value)}
        />
      </div>
      <Input
        aria-label="Site address"
        placeholder="Site address"
        value={siteAddress}
        maxLength={300}
        onChange={(e) => setSiteAddress(e.target.value)}
      />
      <Input
        aria-label="Note"
        placeholder="Note (optional)"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={items.length === 0 || tooMany || !carrierName.trim() || create.isPending}
        >
          Make pass
        </Button>
      </div>
    </form>
  );
}
