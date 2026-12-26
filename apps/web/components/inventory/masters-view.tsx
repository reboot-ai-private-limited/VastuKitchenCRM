'use client';

import { MASTER_KINDS, MASTER_LABEL, type CreateMasterBodyDto, type MasterDto, type MasterKind, CUT_TYPE_LABEL, type CutType, UNIT_FAMILIES, UNIT_FAMILY_BASE, UNIT_FAMILY_LABEL, type UnitFamily } from '@vastu/contracts';
import { Archive, ArchiveRestore, Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCreateMaster, useMasters, useUpdateMaster } from '@/lib/api/inventory';
import { cn } from '@/lib/utils';

const SINGULAR: Record<MasterKind, string> = {
  warehouse: 'warehouse',
  location: 'location',
  gst: 'GST slab',
  unit: 'unit',
  vendor: 'vendor',
  brand: 'brand',
  category: 'category',
};

const HINT: Record<MasterKind, string> = {
  warehouse: 'Where stock is kept. The short name starts every location, like MAIN/Rack 1.',
  location: 'A place inside a warehouse or inside another location: MAIN/Stock, then MAIN/Stock/Rack 1.',
  gst: 'The GST slabs offered in every GST dropdown: quotations, purchase and sales.',
  unit: 'How products are counted, and whether things counted this way are cut.',
  vendor: 'Who you buy from.',
  brand: 'Brand names a product variant can carry.',
  category: 'Groups products in lists and reports.',
};

const sel =
  'border-input bg-background h-9 w-full rounded-md border px-2 text-sm disabled:opacity-50';

export function MastersView() {
  const router = useRouter();
  const asked = useSearchParams().get('tab');
  const kind: MasterKind = MASTER_KINDS.find((k) => k === asked && k !== 'vendor') ?? 'warehouse';
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<MasterDto | 'new' | null>(null);
  const list = useMasters(kind, { includeArchived: showArchived });
  const update = useUpdateMaster();
  const rows = list.data?.items ?? [];

  function toggleArchive(m: MasterDto) {
    update.mutate(
      { id: m.id, body: { archived: !m.archived } },
      {
        onSuccess: () => toast.success(m.archived ? 'Restored' : 'Archived'),
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save.'),
      },
    );
  }

  return (
    <PageBody>
      <PageHeader
        title="Masters"
        description={HINT[kind]}
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add {SINGULAR[kind]}
          </Button>
        }
      />
      <Tabs value={kind} onValueChange={(k) => router.replace(`/inventory/masters?tab=${k}`, { scroll: false })}>
        <TabsList variant="line" className="h-auto max-w-full justify-start overflow-x-auto border-b">
          {MASTER_KINDS.filter((k) => k !== 'vendor').map((k) => (
            <TabsTrigger key={k} value={k} className="flex-none px-3 py-2">
              {MASTER_LABEL[k]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="bg-card overflow-hidden rounded-xl border">
        {list.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={SlidersHorizontal}
            title={`No ${MASTER_LABEL[kind].toLowerCase()} yet`}
            action={
              <Button onClick={() => setEditing('new')}>
                <Plus /> Add {SINGULAR[kind]}
              </Button>
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{kind === 'location' ? 'Location' : 'Name'}</TableHead>
                {kind === 'warehouse' && <TableHead>Short name</TableHead>}
                {kind === 'warehouse' && <TableHead>Address</TableHead>}
                {kind === 'gst' && <TableHead className="text-right">Rate</TableHead>}
                {kind === 'unit' && <TableHead>Short form</TableHead>}
                {kind === 'unit' && <TableHead>Cutting</TableHead>}
                {kind === 'unit' && <TableHead>Converts</TableHead>}
                {kind === 'vendor' && <TableHead>GSTIN</TableHead>}
                {kind === 'vendor' && <TableHead>Phone</TableHead>}
                <TableHead className="w-24 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((m) => (
                <TableRow key={m.id} className={cn(m.archived && 'text-muted-foreground')}>
                  <TableCell className="font-medium">
                    {m.fullName ?? m.name}
                    {m.archived && <span className="ml-2 text-xs">(archived)</span>}
                  </TableCell>
                  {kind === 'warehouse' && <TableCell>{m.shortName}</TableCell>}
                  {kind === 'warehouse' && <TableCell>{m.address ?? '—'}</TableCell>}
                  {kind === 'gst' && <TableCell className="text-right tabular-nums">{m.percent}%</TableCell>}
                  {kind === 'unit' && <TableCell>{m.shortName}</TableCell>}
                  {kind === 'unit' && <TableCell>{CUT_TYPE_LABEL[m.cutType ?? 'NONE']}</TableCell>}
                  {kind === 'unit' && <TableCell>{m.family ? `${UNIT_FAMILY_LABEL[m.family]}: ${m.factor} ${UNIT_FAMILY_BASE[m.family]}` : '—'}</TableCell>}
                  {kind === 'vendor' && <TableCell>{m.gstin ?? '—'}</TableCell>}
                  {kind === 'vendor' && <TableCell>{m.phone ?? '—'}</TableCell>}
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${m.name}`}
                      onClick={() => setEditing(m)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${m.archived ? 'Restore' : 'Archive'} ${m.name}`}
                      disabled={update.isPending}
                      onClick={() => toggleArchive(m)}
                    >
                      {m.archived ? <ArchiveRestore /> : <Archive />}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <label className="text-muted-foreground flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
        />
        Show archived
      </label>

      {editing && (
        <MasterDialog
          // Remounted per entry, so the form always starts from the right values.
          key={editing === 'new' ? `new-${kind}` : editing.id}
          kind={kind}
          master={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </PageBody>
  );
}

export function MasterDialog({
  kind,
  master,
  onClose,
}: {
  kind: MasterKind;
  master: MasterDto | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(master?.name ?? '');
  const [shortName, setShortName] = useState(master?.shortName ?? '');
  const [address, setAddress] = useState(master?.address ?? '');
  const [percent, setPercent] = useState(master?.percent != null ? String(master.percent) : '');
  const [gstin, setGstin] = useState(master?.gstin ?? '');
  const [phone, setPhone] = useState(master?.phone ?? '');
  const [parentId, setParentId] = useState('');
  const [cutType, setCutType] = useState<CutType | ''>(master?.cutType ?? '');
  const [family, setFamily] = useState<UnitFamily | ''>(master?.family ?? '');
  const [factor, setFactor] = useState(master?.factor != null ? String(master.factor) : '');
  const size = family ? Number(factor) : null;
  const [error, setError] = useState<string | null>(null);
  const warehouses = useMasters('warehouse', { enabled: kind === 'location' && !master });
  const places = useMasters('location', { enabled: kind === 'location' && !master });
  const create = useCreateMaster();
  const pathPreview =
    (warehouses.data?.items ?? []).find((w) => w.id === parentId)?.shortName ??
    (places.data?.items ?? []).find((l) => l.id === parentId)?.fullName ??
    '';
  const update = useUpdateMaster();
  const pending = create.isPending || update.isPending;

  const pct = percent.trim() === '' ? null : Number(percent);
  const ready =
    name.trim() !== '' &&
    (kind !== 'warehouse' || /^[A-Za-z0-9]{2,10}$/.test(shortName.trim())) &&
    (kind !== 'unit' || (shortName.trim() !== '' && (size === null || size > 0))) &&
    (kind !== 'gst' || (pct !== null && pct >= 0 && pct <= 100)) &&
    (kind !== 'location' || parentId !== '');

  const fail = (e: unknown) =>
    setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const done = (saved?: MasterDto) => {
    toast.success(master ? 'Saved' : 'Added');
    if (saved?.leftAlone?.length) toast.warning(`Still being cut, so left as they are: ${saved.leftAlone.join(', ')}`, { duration: 10_000 });
    onClose();
  };

  function submit() {
    setError(null);
    const n = name.trim();
    if (master) {
      update.mutate(
        {
          id: master.id,
          body: {
            name: n,
            ...(kind === 'warehouse' || kind === 'unit' ? { shortName: shortName.trim() } : {}),
            ...(kind === 'unit' ? { cutType: cutType || null, family: family || null, factor: size } : {}),
            ...(kind === 'warehouse' ? { address: address.trim() || null } : {}),
            ...(kind === 'gst' && pct !== null ? { percent: pct } : {}),
            ...(kind === 'vendor'
              ? { gstin: gstin.trim() || null, phone: phone.trim() || null, address: address.trim() || null }
              : {}),
          },
        },
        { onSuccess: done, onError: fail },
      );
      return;
    }
    const body: CreateMasterBodyDto =
      kind === 'warehouse'
        ? { kind, name: n, shortName: shortName.trim().toUpperCase(), address: address.trim() || null }
        : kind === 'location'
          ? { kind, name: n, parentId }
          : kind === 'gst'
            ? { kind, name: n, percent: pct ?? 0 }
            : kind === 'unit'
              ? { kind, name: n, shortName: shortName.trim(), cutType: cutType || null, family: family || null, factor: size }
              : kind === 'vendor'
                ? { kind, name: n, gstin: gstin.trim() || null, phone: phone.trim() || null, address: address.trim() || null }
                : { kind, name: n };
    create.mutate(body, { onSuccess: done, onError: fail });
  }

  return (
    <Dialog open onOpenChange={(o) => !pending && !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {master ? 'Edit' : 'Add'} {SINGULAR[kind]}
          </DialogTitle>
          <DialogDescription>{HINT[kind]}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !pending) submit();
          }}
        >
          {kind === 'location' && !master && (
            <div className="space-y-1.5">
              <Label htmlFor="m-wh">Inside</Label>
              <select
                id="m-wh"
                className={sel}
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
              >
                <option value="">Pick a warehouse or a location</option>
                <optgroup label="Warehouses">
                  {(warehouses.data?.items ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.shortName ?? w.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Locations">
                  {(places.data?.items ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.fullName ?? l.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              {parentId && <p className="text-muted-foreground text-xs">Becomes {pathPreview}/{name.trim() || '…'}</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="m-name">{kind === 'location' ? 'Name (Stock, Rack 1 …)' : 'Name'}</Label>
            <Input id="m-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          {kind === 'unit' && (
            <div className="space-y-1.5">
              <Label htmlFor="m-cut">Cutting</Label>
              <select id="m-cut" className={sel} value={cutType} onChange={(e) => setCutType(e.target.value as CutType | '')}>
                <option value="">{CUT_TYPE_LABEL.NONE}</option>
                <option value="LENGTH">{CUT_TYPE_LABEL.LENGTH} (bars, profiles)</option>
                <option value="SHEET">{CUT_TYPE_LABEL.SHEET} (boards, length × width)</option>
              </select>
              <p className="text-muted-foreground text-xs">Products counted in this unit follow it, unless a product says otherwise.</p>
            </div>
          )}
          {kind === 'unit' && (
            <div className="space-y-1.5">
              <Label htmlFor="m-family">Family</Label>
              <select id="m-family" className={sel} value={family} onChange={(e) => setFamily(e.target.value as UnitFamily | '')}>
                <option value="">None (does not convert)</option>
                {UNIT_FAMILIES.map((f) => (
                  <option key={f} value={f}>{UNIT_FAMILY_LABEL[f]}</option>
                ))}
              </select>
              {family && (
                <label className="flex items-center gap-2 text-sm" htmlFor="m-factor">
                  1 of this =
                  <Input id="m-factor" className="w-32" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />
                  {UNIT_FAMILY_BASE[family]}
                </label>
              )}
              <p className="text-muted-foreground text-xs">Orders can use any unit of the same family.</p>
            </div>
          )}
          {(kind === 'warehouse' || kind === 'unit') && (
            <div className="space-y-1.5">
              <Label htmlFor="m-short">{kind === 'warehouse' ? 'Short name' : 'Short form'}</Label>
              <Input
                id="m-short"
                value={shortName}
                maxLength={kind === 'warehouse' ? 10 : 12}
                onChange={(e) => setShortName(e.target.value)}
              />
            </div>
          )}
          {kind === 'gst' && (
            <div className="space-y-1.5">
              <Label htmlFor="m-pct">Rate (%)</Label>
              <Input
                id="m-pct"
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
            </div>
          )}
          {kind === 'vendor' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="m-gstin">GSTIN (optional)</Label>
                <Input id="m-gstin" value={gstin} maxLength={20} onChange={(e) => setGstin(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="m-phone">Phone (optional)</Label>
                <Input id="m-phone" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>
          )}
          {(kind === 'warehouse' || kind === 'vendor') && (
            <div className="space-y-1.5">
              <Label htmlFor="m-addr">Address (optional)</Label>
              <Input id="m-addr" value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || pending}>
              {master ? 'Save' : 'Add'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
