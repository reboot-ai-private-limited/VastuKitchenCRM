'use client';

import { SizeInput, sizeReady, type SizeValue } from './size-inputs';
import { DAMAGE_REASON_LABELS, DAMAGE_REASONS, type CutPieceDto, type DamageReason, type DeliveryDto, formatFeet, formatSize, roundFeet} from '@vastu/contracts';
import { Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCanEdit } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { useCreateCutPieces, useCutPieceAction, useCuttableSizes } from '@/lib/api/cut-pieces';
import { useMasters } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';
import { SizeSelect } from './size-select';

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

type Piece = SizeValue & { key: number };
let seq = 0;
const piece = (): Piece => ({ key: ++seq, length: null, width: null });
const typed = (p: SizeValue) => p.length !== null || p.width !== null;

/** One row per piece being kept. */
function Pieces({ title, sheet, values, onChange }: { title: string; sheet: boolean; values: Piece[]; onChange: (v: Piece[]) => void }) {
  return (
    <div className="space-y-2">
      <Label>{title}</Label>
      {values.map((v, i) => (
        <div key={v.key} className="flex items-center gap-2">
          <SizeInput label={`Piece ${i + 1}`} sheet={sheet} value={v} onChange={(s) => onChange(values.map((x) => (x.key === v.key ? { ...s, key: v.key } : x)))} />
          {values.length > 1 && (
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove piece ${i + 1}`} onClick={() => onChange(values.filter((x) => x.key !== v.key))}>
              <X />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...values, piece()])}>
        <Plus /> Another piece
      </Button>
    </div>
  );
}

/** The request fields for a list of pieces; null when one is half typed. */
const sent = (values: SizeValue[], sheet: boolean) =>
  values.every((v) => sizeReady(v, sheet))
    ? { lengths: values.map((v) => v.length as number), ...(sheet ? { widths: values.map((v) => v.width as number) } : {}) }
    : null;

/** Cut a bar that is on the shelf, or note down a piece that is already lying around. */
export function AddPieceDialog({ source, onClose }: { source: 'CUT' | 'LEFTOVER'; onClose: () => void }) {
  const cutting = source === 'CUT';
  const sizes = useCuttableSizes();
  const mayMark = useCanEdit('stocks');
  const create = useCreateCutPieces();
  const [variantId, setVariantId] = useState('');
  const [barLocationId, setBar] = useState('');
  const [locationId, setLocation] = useState('');
  const [pieces, setPieces] = useState(() => [piece()]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scrap, setScrap] = useState(false);
  const size = sizes.data?.find((s) => s.variantId === variantId);
  const sheet = !!size?.width;
  const used = pieces.filter(typed).map((p) => p.length ?? 0);
  // A bar has one rest to work out; what is left of a sheet is whatever staff list.
  const rest = cutting && size && !sheet && used.length > 0 ? roundFeet(size.length - used.reduce((n, l) => n + l, 0)) : 0;

  function submit() {
    const parsed = sent(pieces, sheet);
    if (!variantId) return setError('Pick the product.');
    if (cutting && !barLocationId) return setError('Pick where the bar is taken from.');
    if (!parsed) return setError(sheet ? 'Enter both sides of each piece.' : 'Enter the length of each piece.');
    const keepAt = locationId || barLocationId;
    if (!keepAt) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source, variantId, locationId: keepAt, barLocationId: cutting ? barLocationId : null, deliveryId: null, ...parsed, ...(rest > 0.001 && !scrap ? { lengths: [...parsed.lengths, rest] } : {}), note: note.trim() || null },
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
            <SizeSelect
              id="cp-size"
              value={variantId}
              options={(sizes.data ?? []).map((s) => ({ id: s.variantId, label: `${s.label} (${formatSize(s)})`, hint: s.code }))}
              onPick={(id) => { setVariantId(id); setBar(''); setPieces([piece()]); }}
            />
          </Field>
          {sizes.data?.length === 0 && (
            <div className="bg-muted space-y-2 rounded-md p-3 text-sm">
              <p>No product is marked “Can be cut” yet, so there is nothing to pick.</p>
              {mayMark ? (
                <Button asChild size="sm" variant="outline">
                  <Link href="/inventory/products?cut=1">Mark products</Link>
                </Button>
              ) : (
                <p>Ask someone who manages products to mark them.</p>
              )}
            </div>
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
          <Pieces key={variantId} title={sheet ? 'Size of each piece you keep (the rest of the sheet is waste)' : 'Length of each piece you keep'} sheet={sheet} values={pieces} onChange={setPieces} />
          {rest > 0.001 && (
            <div className="bg-muted rounded-md p-3 text-sm">
              <p>{formatFeet(rest)} is left. {scrap ? 'It will be thrown away.' : 'It will be saved as another piece.'}</p>
              <label className="mt-1 flex items-center gap-2">
                <input type="checkbox" checked={scrap} onChange={(e) => setScrap(e.target.checked)} /> Throw it away
              </label>
            </div>
          )}
          {rest < -0.001 && <p role="alert" className="text-destructive text-sm">The pieces add up to more than the bar.</p>}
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
  const [pieces, setPieces] = useState(() => [piece()]);
  const [error, setError] = useState<string | null>(null);
  const sheet = !!lines.find((l) => l.variantId === variantId)?.barWidth;

  function submit() {
    const parsed = sent(pieces, sheet);
    if (!parsed) return setError(sheet ? 'Enter both sides of each piece.' : 'Enter the length of each piece.');
    if (!locationId) return setError('Pick where the pieces are kept.');
    setError(null);
    create.mutate(
      { source: 'DELIVERY', variantId, locationId, barLocationId: null, deliveryId: delivery.id, ...parsed, note: null },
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
            <SizeSelect
              id="lo-product"
              value={variantId}
              options={lines.map((l) => ({ id: l.variantId, label: `${l.label} (${formatSize({ length: l.barLength as number, width: l.barWidth })}, ${formatQty(l.delivered)} sent)`, hint: l.code }))}
              onPick={(id) => { setVariantId(id); setPieces([piece()]); }}
            />
          </Field>
          <Pieces key={variantId} title={sheet ? 'Size of each piece you keep' : 'Length of each piece you keep'} sheet={sheet} values={pieces} onChange={setPieces} />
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
  const sheet = !!piece_.width;
  const [split, setSplit] = useState(() => [piece()]);
  const [size, setSize] = useState<SizeValue>({ length: null, width: null });
  const [why, setWhy] = useState('');
  const [damage, setDamage] = useState<DamageReason | ''>('');
  const title = { damage: `${piece_.code} is damaged`, cut: `Cut ${piece_.code}`, correct: `Correct the size of ${piece_.code}`, move: `Move ${piece_.code}`, remove: `Remove ${piece_.code}` }[action];
  const about = {
    damage: `${formatSize(piece_)} is written off and listed with damaged goods.`,
    cut: sheet
      ? `${formatSize(piece_)} is here. Enter what you used, and every piece that is left. The first keeps this code.`
      : `${formatSize(piece_)} is here. Enter what you used up, and any new pieces to keep. The rest stays on this piece.`,
    correct: `Now ${formatSize(piece_)}. For a wrong measurement or a damaged end.`,
    move: `Now in ${piece_.location}.`,
    remove: 'For scrap or a wrong entry. It does not go back into stock. If it is damaged, use Damaged.',
  }[action];

  function submit() {
    let body: unknown;
    if (action === 'cut') {
      if (typed(size) && !sizeReady(size, sheet)) return setError('Enter both sides of what was used.');
      const used = size.length;
      const kept = sent(split.filter(typed), sheet);
      if (!kept) return setError('Enter both sides of each piece.');
      if (used === null && kept.lengths.length === 0) return setError('Enter what was used, or a new piece.');
      body = { used, split: kept.lengths, ...(sheet ? { usedWidth: size.width, splitWidths: kept.widths } : {}), note: null };
    } else if (action === 'correct') {
      if (!sizeReady(size, sheet)) return setError('Enter the right size.');
      if (!why.trim()) return setError('Say why.');
      body = { length: size.length, ...(sheet ? { width: size.width } : {}), reason: why.trim() };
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
          {action === 'cut' && (
            <>
              <div className="space-y-1.5">
                <Label>Used</Label>
                <div>
                  <SizeInput label="Used" sheet={sheet} value={size} onChange={setSize} />
                </div>
              </div>
              <Pieces title={sheet ? 'Pieces left' : 'New pieces to keep (optional)'} sheet={sheet} values={split} onChange={setSplit} />
            </>
          )}
          {action === 'correct' && (
            <>
              <div className="space-y-1.5">
                <Label>Right size</Label>
                <div>
                  <SizeInput label="Right size" sheet={sheet} value={size} onChange={setSize} />
                </div>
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
          <DialogDescription>Saved at {formatSize({ length: piece.originalLength, width: piece.originalWidth })} by {piece.by?.name ?? 'Staff'}, {new Date(piece.at).toLocaleString('en-IN')}.</DialogDescription>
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
