'use client';

import { DAMAGE_REASON_LABELS, DAMAGE_REASONS, type DamageReason, type ImageInputDto, type ProductDto, type StockAtLocationDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { discardProductUpload, useCreateDamage } from '@/lib/api/inventory';
import { formatQty, parseQty } from '@/lib/stocks';
import { ProductImageField } from './product-image-field';

const sel = 'border-input bg-background h-9 w-full rounded-md border px-2 text-sm';

/** Write off damaged stock: it leaves the shelf at once. */
export function DamageDialog({
  product,
  stock,
  initial,
  onClose,
}: {
  product: ProductDto;
  stock: StockAtLocationDto[];
  /** Filled in when coming from a recount that came up short. */
  initial?: { variantId: string; locationId: string; quantity: string } | undefined;
  onClose: () => void;
}) {
  const variants = product.variants.filter((v) => !v.archived);
  const [variantId, setVariantId] = useState(initial?.variantId ?? variants[0]?.id ?? '');
  const [locationId, setLocationId] = useState(initial?.locationId ?? '');
  const [quantity, setQuantity] = useState(initial?.quantity ?? '');
  const [reason, setReason] = useState<DamageReason | ''>('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<ImageInputDto | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const create = useCreateDamage();

  // Only places that hold this variant: nothing else can be damaged.
  const places = stock.filter((s) => s.variantId === variantId && s.quantity > 0);
  const place = places.find((s) => s.locationId === locationId) ?? (places.length === 1 ? places[0] : undefined);
  const n = parseQty(quantity);
  const tooMany = n !== null && place !== undefined && n > place.quantity;
  const ready = place !== undefined && n !== null && n > 0 && !tooMany && reason !== '';

  function close() {
    if (photo) void discardProductUpload(photo.publicId);
    onClose();
  }

  function submit() {
    if (!ready) return;
    setError(null);
    create.mutate(
      { variantId, locationId: place.locationId, quantity: n, reason, note: note.trim() || null, photo: photo ?? null, requestId },
      {
        onSuccess: () => {
          toast.success('Marked damaged');
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !create.isPending && !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark damaged</DialogTitle>
          <DialogDescription>{product.name}: these units are written off and leave stock now.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!create.isPending) submit();
          }}
        >
          {variants.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="d-var">Variant</Label>
              <select id="d-var" className={sel} value={variantId} onChange={(e) => { setVariantId(e.target.value); setLocationId(''); }}>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>{v.code}</option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="d-loc">Location</Label>
            <select id="d-loc" className={sel} value={place?.locationId ?? ''} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">{places.length === 0 ? 'None in stock' : 'Pick a location'}</option>
              {places.map((s) => (
                <option key={s.locationId} value={s.locationId}>{s.location} ({formatQty(s.quantity)})</option>
              ))}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="d-qty">How many ({product.unitShort})</Label>
              <Input id="d-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              {tooMany && <p className="text-destructive text-xs">Only {formatQty(place.quantity)} there.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="d-reason">Reason</Label>
              <select id="d-reason" className={sel} value={reason} onChange={(e) => setReason(e.target.value as DamageReason | '')}>
                <option value="">Pick a reason</option>
                {DAMAGE_REASONS.map((r) => (
                  <option key={r} value={r}>{DAMAGE_REASON_LABELS[r]}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="d-note">Note (optional)</Label>
            <Input id="d-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Photo (optional)</Label>
            <ProductImageField label="Damage photo" current={null} value={photo} onChange={setPhoto} />
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">{error}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={close}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={!ready || create.isPending}>Mark damaged</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
