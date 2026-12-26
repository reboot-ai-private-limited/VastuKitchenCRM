'use client';

import { boxOf, dimsOf, dimsTyped, DimsInput, sizeRow, SizeRows, type DimsValue, type SizeRow } from './size-inputs';
import { DAMAGE_REASON_LABELS, DAMAGE_REASONS, type CutPieceDto, type DamageReason, type DeliveryDto, boxText, type BoxSize } from '@vastu/contracts';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useCreateCutPieces, useCutPieceAction, useCutRacks } from '@/lib/api/cut-pieces';
import { useMasters } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { SizeSelect } from './size-select';
import { VariantPicker } from './variant-picker';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function LocationSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const locations = useMasters('location');
  return (
    <select id={id} className={sel} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pick a location</option>
      {(locations.data?.items ?? []).map((l) => (
        <option key={l.id} value={l.id}>
          {l.fullName}
        </option>
      ))}
    </select>
  );
}

/** The pieces typed; a message when one of them is not a size. Empty rows are left out. */
const typedSizes = (rows: SizeRow[]): BoxSize[] | string => {
  const sizes = rows.filter(dimsTyped).map(boxOf);
  return sizes.every((x): x is BoxSize => !!x) ? sizes : 'Each piece needs a length.';
};

/** The racks holding one kind of a product. */
function FromRack({ variantId, value, onChange }: { variantId: string; value: string; onChange: (v: string) => void }) {
  const stock = useCutRacks(variantId);
  const racks = stock.data ?? [];
  return (
    <Field id="cp-bar" label="Take it from">
      <select id="cp-bar" className={sel} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{stock.data && racks.length === 0 ? 'None in stock' : 'Pick a location'}</option>
        {racks.map((r) => (
          <option key={r.locationId} value={r.locationId}>
            {r.location} ({formatQty(r.quantity)})
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Cut a whole one that is on the shelf, or note down a piece that is already lying around. */
export function AddPieceDialog({ source, onClose }: { source: 'CUT' | 'LEFTOVER'; onClose: () => void }) {
  const cutting = source === 'CUT';
  const create = useCreateCutPieces();
  const [product, setProduct] = useState<{ variantId: string; label: string; unit: string | null } | null>(null);
  const [barLocationId, setBar] = useState('');
  const [locationId, setLocation] = useState('');
  // Which boxes to show is known once the product is picked.
  const [rows, setRows] = useState<SizeRow[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const pieces = typedSizes(rows);
    if (!product) return setError('Pick the product.');
    if (cutting && !barLocationId) return setError('Pick where it is taken from.');
    if (typeof pieces === 'string') return setError(pieces);
    if (pieces.length === 0) return setError('Type the size of each piece you keep.');
    const keepAt = locationId || barLocationId;
    if (!keepAt) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source, variantId: product.variantId, locationId: keepAt, barLocationId: cutting ? barLocationId : null, deliveryId: null, pieces, note: note.trim() || null },
      {
        onSuccess: (made) => {
          toast.success(`Saved ${made.map((p) => p.code).join(', ')}`);
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !create.isPending && !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{cutting ? 'Cut from stock' : 'Add a leftover piece'}</DialogTitle>
          <DialogDescription>
            {cutting ? 'One whole unit is taken out of stock and the pieces you keep are saved.' : 'For a piece that is already there. Stock does not change.'}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!create.isPending) submit();
          }}
        >
          <div className="space-y-1.5">
            <Label>Product</Label>
            <VariantPicker label="Product" value={product?.label ?? ''} onPick={(v) => { setProduct(v); setBar(''); setRows([sizeRow(v.unit)]); }} />
          </div>
          {cutting && product && <FromRack key={product.variantId} variantId={product.variantId} value={barLocationId} onChange={setBar} />}
          {product && (
            <div className="space-y-2">
              <Label>Size of each piece you keep</Label>
              <SizeRows label="Piece" unit={product.unit} rows={rows} onChange={setRows} />
            </div>
          )}
          <Field id="cp-loc" label={cutting ? 'Keep the pieces in (blank: same place)' : 'Keep it in'}>
            <LocationSelect id="cp-loc" value={locationId} onChange={setLocation} />
          </Field>
          <Field id="cp-note" label="Note (optional)">
            <Input id="cp-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What is left from the whole units of one finished delivery, cut in the workshop or brought back from site. */
export function LeftoverDialog({ delivery, onClose }: { delivery: DeliveryDto; onClose: () => void }) {
  const lines = delivery.lines.filter((l) => l.cuts.length === 0 && l.delivered > 0);
  const create = useCreateCutPieces();
  const [variantId, setVariantId] = useState(lines[0]?.variantId ?? '');
  const [locationId, setLocation] = useState('');
  const [rows, setRows] = useState(() => [sizeRow(lines[0]?.unit)]);
  const [error, setError] = useState<string | null>(null);
  const unit = lines.find((l) => l.variantId === variantId)?.unit;

  function submit() {
    const pieces = typedSizes(rows);
    if (typeof pieces === 'string') return setError(pieces);
    if (pieces.length === 0) return setError('Type the size of each piece you keep.');
    if (!locationId) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source: 'DELIVERY', variantId, locationId, barLocationId: null, deliveryId: delivery.id, pieces, note: null },
      {
        onSuccess: (made) => {
          toast.success(`Saved ${made.map((p) => p.code).join(', ')}`);
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !create.isPending && !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Save leftover from {delivery.number}</DialogTitle>
          <DialogDescription>What is left after cutting. It can be used on another job.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!create.isPending) submit();
          }}
        >
          <Field id="lo-product" label="Product">
            <SizeSelect
              id="lo-product"
              value={variantId}
              options={lines.map((l) => ({ id: l.variantId, label: `${l.label} (${formatQty(l.delivered)} sent)`, hint: l.code }))}
              onPick={(id) => { setVariantId(id); setRows([sizeRow(lines.find((l) => l.variantId === id)?.unit)]); }}
            />
          </Field>
          <div className="space-y-2">
            <Label>Size of each piece you keep</Label>
            <SizeRows label="Piece" unit={unit} rows={rows} onChange={setRows} />
          </div>
          <Field id="lo-loc" label="Keep it in">
            <LocationSelect id="lo-loc" value={locationId} onChange={setLocation} />
          </Field>
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type PieceAction = 'cut' | 'correct' | 'move' | 'remove' | 'damage';

export function PieceActionDialog({ piece: piece_, action, onClose }: { piece: CutPieceDto; action: PieceAction; onClose: () => void }) {
  const act = useCutPieceAction();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(() => [sizeRow(piece_.unit)]);
  const [nothingLeft, setNothingLeft] = useState(false);
  const [size, setSize] = useState<DimsValue>(() => dimsOf(piece_.size));
  const [why, setWhy] = useState('');
  const [damage, setDamage] = useState<DamageReason | ''>('');
  const title = { damage: `${piece_.code} is damaged`, cut: `Cut ${piece_.code}`, correct: `Correct the size of ${piece_.code}`, move: `Move ${piece_.code}`, remove: `Remove ${piece_.code}` }[action];
  const about = {
    damage: `${boxText(piece_.size)} is written off and listed with damaged goods.`,
    cut: `${boxText(piece_.size)} is here. Type every piece that is left after the cut. The first keeps this code.`,
    correct: `Now ${boxText(piece_.size)}. For a wrong measurement or a damaged end.`,
    move: `Now in ${piece_.location}.`,
    remove: 'For scrap or a wrong entry. It does not go back into stock. If it is damaged, use Damaged.',
  }[action];

  function submit() {
    let body: unknown;
    if (action === 'cut') {
      const kept = nothingLeft ? [] : typedSizes(left);
      if (typeof kept === 'string') return setError(kept);
      if (!nothingLeft && kept.length === 0) return setError('Type what is left, or tick "Nothing left".');
      body = { left: kept, nothingLeft, note: null };
    } else if (action === 'correct') {
      const right = boxOf(size);
      if (!right) return setError('Enter the right size.');
      if (!why.trim()) return setError('Say why.');
      body = { size: right, reason: why.trim() };
    } else if (action === 'move') {
      if (!value) return setError('Pick a location.');
      body = { locationId: value };
    } else if (action === 'remove') {
      if (!value.trim()) return setError('Say why.');
      body = { reason: value.trim() };
    } else if (action === 'damage') {
      if (!damage) return setError('Pick a reason.');
      body = { damaged: damage, reason: value.trim() || DAMAGE_REASON_LABELS[damage] };
    }
    setError(null);
    act.mutate(
      { id: piece_.id, action: action === 'damage' ? 'remove' : action, body },
      {
        onSuccess: () => {
          toast.success('Saved');
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !act.isPending && !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!act.isPending) submit();
          }}
        >
          {action === 'cut' && (
            <div className="space-y-2">
              <Label>What is left</Label>
              {!nothingLeft && <SizeRows label="Piece left" unit={piece_.unit} rows={left} onChange={setLeft} />}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={nothingLeft} onChange={(e) => setNothingLeft(e.target.checked)} /> Nothing left
              </label>
            </div>
          )}
          {action === 'correct' && (
            <>
              <div className="space-y-1.5">
                <Label>Right size</Label>
                <DimsInput label="Right size" unit={piece_.unit} value={size} onChange={(p) => setSize((v) => ({ ...v, ...p }))} />
              </div>
              <Field id="pa-why2" label="Why">
                <Input id="pa-why2" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
              </Field>
            </>
          )}
          {action === 'move' && (
            <Field id="pa-loc" label="Move to">
              <LocationSelect id="pa-loc" value={value} onChange={setValue} />
            </Field>
          )}
          {action === 'damage' && (
            <>
              <Field id="pa-reason" label="Reason">
                <select id="pa-reason" className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm" value={damage} onChange={(e) => setDamage(e.target.value as DamageReason | '')}>
                  <option value="">Pick a reason</option>
                  {DAMAGE_REASONS.map((r) => (
                    <option key={r} value={r}>{DAMAGE_REASON_LABELS[r]}</option>
                  ))}
                </select>
              </Field>
              <Field id="pa-note" label="Note (optional)">
                <Input id="pa-note" value={value} maxLength={300} onChange={(e) => setValue(e.target.value)} />
              </Field>
            </>
          )}
          {action === 'remove' && (
            <Field id="pa-why" label="Why">
              <Input id="pa-why" value={value} maxLength={300} onChange={(e) => setValue(e.target.value)} />
            </Field>
          )}
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={act.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant={action === 'remove' || action === 'damage' ? 'destructive' : 'default'} disabled={act.isPending}>
              {act.isPending ? 'Saving…' : action === 'remove' ? 'Remove' : action === 'damage' ? 'Mark damaged' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PieceHistoryDialog({ piece, onClose }: { piece: CutPieceDto; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{piece.code} history</DialogTitle>
          <DialogDescription>Saved by {piece.by?.name ?? 'Staff'}, {new Date(piece.at).toLocaleString('en-IN')}.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-sm">
          {piece.history.map((h) => (
            <li key={h.at + h.text}>
              {h.text}
              <span className="text-muted-foreground block text-xs">{h.by}, {new Date(h.at).toLocaleString('en-IN')}</span>
            </li>
          ))}
          {piece.history.length === 0 && <li className="text-muted-foreground">Nothing done to it since.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
