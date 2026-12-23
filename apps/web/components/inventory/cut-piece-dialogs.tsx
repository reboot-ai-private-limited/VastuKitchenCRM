'use client';

import type { CutPieceDto, DeliveryDto } from '@vastu/contracts';
import { Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useCreateCutPieces, useCutPieceAction, useCuttableSizes } from '@/lib/api/cut-pieces';
import { useMasters } from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';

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

/** One box per piece being kept. */
function Lengths({ values, onChange }: { values: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="cp-len-0">Length of each piece you keep (ft)</Label>
      {values.map((v, i) => (
        <div key={i} className="flex gap-2">
          <Input
            id={`cp-len-${i}`}
            aria-label={`Piece ${i + 1} length in feet`}
            inputMode="decimal"
            placeholder="e.g. 8"
            value={v}
            onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
          />
          {values.length > 1 && (
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove piece ${i + 1}`} onClick={() => onChange(values.filter((_, j) => j !== i))}>
              <X />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...values, ''])}>
        <Plus /> Another piece
      </Button>
    </div>
  );
}

const lengthsOf = (values: string[]): number[] | null => {
  const out = values.map((v) => parseQty(v));
  return out.every((n): n is number => n !== null && n > 0) ? out : null;
};

/** Cut a bar that is on the shelf, or note down a piece that is already lying around. */
export function AddPieceDialog({ source, onClose }: { source: 'CUT' | 'LEFTOVER'; onClose: () => void }) {
  const cutting = source === 'CUT';
  const sizes = useCuttableSizes();
  const create = useCreateCutPieces();
  const [variantId, setVariantId] = useState('');
  const [barLocationId, setBar] = useState('');
  const [locationId, setLocation] = useState('');
  const [lengths, setLengths] = useState(['']);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const size = sizes.data?.find((s) => s.variantId === variantId);

  function submit() {
    const parsed = lengthsOf(lengths);
    if (!variantId) return setError('Pick the product.');
    if (cutting && !barLocationId) return setError('Pick where the bar is taken from.');
    if (!parsed) return setError('Enter the length of each piece.');
    const keepAt = locationId || barLocationId;
    if (!keepAt) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source, variantId, locationId: keepAt, barLocationId: cutting ? barLocationId : null, deliveryId: null, lengths: parsed, note: note.trim() || null },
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
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{cutting ? 'Cut a bar' : 'Add a leftover piece'}</DialogTitle>
          <DialogDescription>
            {cutting ? 'One full bar is taken out of stock and the pieces you keep are saved.' : 'For a piece that is already there. Stock does not change.'}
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
          <Field id="cp-size" label="Product">
            <select id="cp-size" className={sel} value={variantId} onChange={(e) => { setVariantId(e.target.value); setBar(''); }}>
              <option value="">Pick a product</option>
              {(sizes.data ?? []).map((s) => (
                <option key={s.variantId} value={s.variantId}>
                  {s.label} ({formatQty(s.length)} ft)
                </option>
              ))}
            </select>
          </Field>
          {sizes.data?.length === 0 && (
            <p className="text-muted-foreground text-sm">No product can be cut yet. Edit a product, tick “Can be cut” and enter its length.</p>
          )}
          {cutting && size && (
            <Field id="cp-bar" label="Take the bar from">
              <select id="cp-bar" className={sel} value={barLocationId} onChange={(e) => setBar(e.target.value)}>
                <option value="">{size.racks.length > 0 ? 'Pick a location' : 'No full bar is free'}</option>
                {size.racks.map((r) => (
                  <option key={r.locationId} value={r.locationId}>
                    {r.name} ({formatQty(r.free)} free)
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Lengths values={lengths} onChange={setLengths} />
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

/** What is left from the bars of one finished delivery, cut in the workshop or brought back from site. */
export function LeftoverDialog({ delivery, onClose }: { delivery: DeliveryDto; onClose: () => void }) {
  const lines = delivery.lines.filter((l) => l.barLength && l.delivered > 0);
  const create = useCreateCutPieces();
  const [variantId, setVariantId] = useState(lines[0]?.variantId ?? '');
  const [locationId, setLocation] = useState('');
  const [lengths, setLengths] = useState(['']);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const parsed = lengthsOf(lengths);
    if (!parsed) return setError('Enter the length of each piece.');
    if (!locationId) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source: 'DELIVERY', variantId, locationId, barLocationId: null, deliveryId: delivery.id, lengths: parsed, note: null },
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
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Save leftover from {delivery.number}</DialogTitle>
          <DialogDescription>What is left of the bar after cutting. It can be used on another job.</DialogDescription>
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
            <select id="lo-product" className={sel} value={variantId} onChange={(e) => setVariantId(e.target.value)}>
              {lines.map((l) => (
                <option key={l.id} value={l.variantId}>
                  {l.label} ({formatQty(l.barLength as number)} ft, {formatQty(l.delivered)} sent)
                </option>
              ))}
            </select>
          </Field>
          <Lengths values={lengths} onChange={setLengths} />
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

export type PieceAction = 'use' | 'move' | 'remove' | 'undo';

export function PieceActionDialog({ piece, action, onClose }: { piece: CutPieceDto; action: PieceAction; onClose: () => void }) {
  const act = useCutPieceAction();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const title = { use: `Use ${piece.code}`, move: `Move ${piece.code}`, remove: `Remove ${piece.code}`, undo: 'Undo this cut' }[action];
  const about = {
    use: `${formatQty(piece.length)} ft is here. Enter how much was used; the rest stays on this piece.`,
    move: `Now in ${piece.location}.`,
    remove: 'For scrap, damage or a wrong entry. It does not go back into stock.',
    undo: 'All pieces of this cut are removed and the full bar goes back into stock.',
  }[action];

  function submit() {
    let body: unknown;
    if (action === 'use') {
      const n = parseQty(value);
      if (n === null || n <= 0) return setError('Enter the length used.');
      body = { length: n, note: null };
    } else if (action === 'move') {
      if (!value) return setError('Pick a location.');
      body = { locationId: value };
    } else if (action === 'remove') {
      if (!value.trim()) return setError('Say why.');
      body = { reason: value.trim() };
    }
    setError(null);
    act.mutate(
      { id: piece.id, action, body },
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
      <DialogContent>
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
          {action === 'use' && (
            <Field id="pa-len" label="Length used (ft)">
              <Input id="pa-len" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
            </Field>
          )}
          {action === 'move' && (
            <Field id="pa-loc" label="Move to">
              <LocationSelect id="pa-loc" value={value} onChange={setValue} />
            </Field>
          )}
          {action === 'remove' && (
            <Field id="pa-why" label="Why">
              <Input id="pa-why" value={value} maxLength={300} onChange={(e) => setValue(e.target.value)} />
            </Field>
          )}
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={act.isPending} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant={action === 'remove' ? 'destructive' : 'default'} disabled={act.isPending}>
              {act.isPending ? 'Saving…' : action === 'undo' ? 'Undo the cut' : action === 'remove' ? 'Remove' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
