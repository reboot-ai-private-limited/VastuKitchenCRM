'use client';

import { SizeInput, sizeReady } from './size-inputs';
import { CATCH_ALL_UNIT, type CreateProductBodyDto,
  ImageInputDto,
  ProductDto,
  UpdateProductBodyDto, type CutType, sheetSizeFromName} from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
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
import { ApiError } from '@/lib/api/client';
import { discardProductUpload, useCreateProduct, useMasters, useUpdateProduct } from '@/lib/api/inventory';
import { parseQty } from '@/lib/stocks';
import { ProductImageField } from './product-image-field';

const sel = 'border-input aria-invalid:border-destructive bg-background h-9 w-full rounded-md border px-2 text-sm disabled:opacity-50';

interface Row {
  key: string;
  id?: string;
  code: string;
  brandId: string;
  size: string;
  color: string;
  dimension: string;
  length: number | null;
  width: number | null;
  salePrice: string;
  opening: string;
  archived: boolean;
  /** undefined = keep, null = remove, object = new picture. */
  image: ImageInputDto | null | undefined;
  current: ProductDto['variants'][number]['image'];
}

let seq = 0;
const blankRow = (): Row => ({
  key: `new-${++seq}`,
  code: '',
  brandId: '',
  size: '',
  color: '',
  dimension: '',
  length: null,
  width: null,
  salePrice: '',
  opening: '0',
  archived: false,
  image: undefined,
  current: null,
});

const money = (v: string): number | null | 'bad' => {
  if (v.trim() === '') return null;
  const n = Number(v.replace(/,/g, ''));
  return Number.isInteger(n) && n >= 0 ? n : 'bad';
};

/** Add a product (with variants and opening stock) or edit one. Variants are archived, never deleted. */
export function ProductDialog({
  product,
  onClose,
}: {
  product: ProductDto | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(product?.name ?? '');
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? '');
  const [unitId, setUnitId] = useState(product?.unitId ?? '');
  const [gstId, setGstId] = useState(product?.gstId ?? '');
  const [vendorId, setVendorId] = useState(product?.vendorId ?? '');
  const [minLevel, setMinLevel] = useState(String(product?.minLevel ?? 0));
  const [salePrice, setSalePrice] = useState(product?.salePrice != null ? String(product.salePrice) : '');
  const [costPrice, setCostPrice] = useState(product?.costPrice != null ? String(product.costPrice) : '');
  const [cutting, setCutting] = useState<CutType | ''>(product?.canBeCut ? product.cutType : '');
  const canBeCut = cutting !== '';
  const sheet = cutting === 'SHEET';
  // Bumped when sizes are filled in from the name, so the boxes show them.
  const [filled, setFilled] = useState(0);
  const [image, setImage] = useState<ImageInputDto | null | undefined>(undefined);
  const [locationId, setLocationId] = useState('');
  const [rows, setRows] = useState<Row[]>(
    product
      ? product.variants.map((v) => ({
          key: v.id,
          id: v.id,
          code: v.code,
          brandId: v.brandId ?? '',
          size: v.size ?? '',
          color: v.color ?? '',
          dimension: v.dimension ?? '',
          length: v.length,
          width: v.width,
          salePrice: v.salePrice != null ? String(v.salePrice) : '',
          opening: '0',
          archived: v.archived,
          image: undefined,
          current: v.image,
        }))
      : [blankRow()],
  );
  // A product that comes in one plain kind needs no variant list: just a code (made from the name if left empty) and opening stock.
  const [kinds, setKinds] = useState(
    !!product && (product.variants.length > 1 || product.variants.some((v) => v.size || v.color || v.dimension || v.brandId || v.salePrice != null)),
  );
  const [error, setError] = useState<string | null>(null);

  const categories = useMasters('category');
  const units = useMasters('unit');
  const gst = useMasters('gst');
  const vendors = useMasters('vendor');
  const brands = useMasters('brand');
  const locations = useMasters('location', { enabled: !product });
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const pending = create.isPending || update.isPending;

  const patch = (key: string, p: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  function chooseCutting(next: CutType | '') {
    setCutting(next);
    const found = next === 'SHEET' ? sheetSizeFromName(name) : null;
    if (found) setRows((rs) => rs.map((r) => (r.width ? r : { ...r, ...found })));
    setFilled((n) => n + 1);
  }
  const min = parseQty(minLevel);
  const sale = money(salePrice);
  const cost = money(costPrice);
  const needsLocation = !product && rows.some((r) => (parseQty(r.opening) ?? 0) > 0);
  const [tried, setTried] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // The catch-all "Unit" is pre-selected on a new product, once the master list is in.
  const catchAll = units.data?.items.find((u) => u.name === CATCH_ALL_UNIT[0])?.id ?? '';
  const unit = unitId || (!product ? catchAll : '');
  const errors: Record<string, string> = {};
  if (name.trim() === '') errors['p-name'] = 'Enter the product name.';
  if (unit === '') errors['p-unit'] = 'Pick what it is counted in.';
  if (min === null) errors['p-min'] = 'Enter a number, 0 or more.';
  if (sale === 'bad') errors['p-sale'] = 'Whole rupees, 0 or more.';
  if (cost === 'bad') errors['p-cost'] = 'Whole rupees, 0 or more.';
  rows.forEach((r, i) => {
    if (r.code.trim() === '' && (kinds || !!r.id)) errors[`v-code-${r.key}`] = `Enter a code for variant ${i + 1}.`;
    if (money(r.salePrice) === 'bad') errors[`v-price-${r.key}`] = 'Whole rupees.';
    if (canBeCut && !r.archived && !sizeReady(r, sheet)) errors[`v-len-${r.key}`] = sheet ? 'Enter both sides.' : 'Enter the length.';
    if (parseQty(r.opening) === null) errors[`v-open-${r.key}`] = 'Enter a number.';
  });
  if (needsLocation && locationId === '') errors['p-loc'] = 'Pick where the opening stock is kept.';
  const err = (id: string) =>
    tried && errors[id] ? (
      <p role="alert" className="text-destructive mt-1 text-xs">
        {errors[id]}
      </p>
    ) : null;
  const bad = (id: string) => (tried && errors[id] ? true : undefined);

  const fail = (e: unknown) =>
    setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
  const done = () => {
    toast.success(product ? 'Product saved' : 'Product added');
    onClose();
  };
  /** Closing without saving: pictures uploaded in this form are deleted from storage. */
  const cancel = () => {
    if (image) void discardProductUpload(image.publicId);
    for (const r of rows) if (r.image) void discardProductUpload(r.image.publicId);
    onClose();
  };

  function tryToSubmit() {
    setTried(true);
    const first = Object.keys(errors)[0];
    if (first) {
      const el = form.current?.querySelector<HTMLElement>(`#${CSS.escape(first)}`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
      return;
    }
    submit();
  }

  function submit() {
    if (min === null || sale === 'bad' || cost === 'bad') return;
    setError(null);
    const variantBase = (r: Row) => ({
      ...(r.code.trim() !== '' ? { code: r.code.trim().toUpperCase() } : {}),
      brandId: r.brandId || null,
      size: r.size.trim() || null,
      color: r.color.trim() || null,
      dimension: r.dimension.trim() || null,
      // Sent only for a product that can be cut, so turning it off keeps what was typed before.
      ...(canBeCut ? { length: r.length, width: sheet ? r.width : null } : {}),
      salePrice: money(r.salePrice) as number | null,
      costPrice: null,
    });
    const common = {
      name: name.trim(),
      categoryId: categoryId || null,
      unitId: unit,
      gstId: gstId || null,
      vendorId: vendorId || null,
      minLevel: min,
      salePrice: sale,
      costPrice: cost,
      canBeCut,
      ...(cutting ? { cutType: cutting } : {}),
    };
    if (product) {
      const body: UpdateProductBodyDto = {
        ...common,
        ...(image !== undefined ? { image } : {}),
        variants: rows.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          ...variantBase(r),
          archived: r.archived,
          ...(r.image !== undefined ? { image: r.image } : {}),
        })),
      };
      update.mutate({ id: product.id, body }, { onSuccess: done, onError: fail });
      return;
    }
    const body: CreateProductBodyDto = {
      ...common,
      image: image ?? null,
      openingLocationId: needsLocation ? locationId : null,
      variants: rows.map((r) => ({
        ...variantBase(r),
        image: r.image ?? null,
        openingQuantity: parseQty(r.opening) ?? 0,
      })),
    };
    create.mutate(body, { onSuccess: done, onError: fail });
  }

  const opts = (items: { id: string; name: string }[] | undefined, none: string) => (
    <>
      <option value="">{none}</option>
      {(items ?? []).map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </>
  );

  return (
    <Dialog open onOpenChange={(o) => !pending && !o && cancel()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{product ? 'Edit product' : 'Add a product'}</DialogTitle>
          <DialogDescription>
            Stock is counted per variant. A product with one kind only needs one variant with a code.
          </DialogDescription>
        </DialogHeader>
        <form
          ref={form}
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) tryToSubmit();
          }}
        >
          <div className="flex gap-4">
            <ProductImageField label="Product picture" current={product?.image ?? null} value={image} onChange={setImage} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label htmlFor="p-name">Name</Label>
              <Input id="p-name" aria-invalid={bad('p-name')} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
              {err('p-name')}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="p-cat">Category</Label>
              <select id="p-cat" className={sel} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {opts(categories.data?.items, 'None')}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-unit">Counted in</Label>
              <select id="p-unit" aria-invalid={bad('p-unit')} className={sel} value={unit} onChange={(e) => setUnitId(e.target.value)}>
                {opts(units.data?.items, 'Pick a unit')}
              </select>
              {err('p-unit')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-gst">GST</Label>
              <select id="p-gst" className={sel} value={gstId} onChange={(e) => setGstId(e.target.value)}>
                <option value="">None</option>
                {(gst.data?.items ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.percent}%
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-vendor">Usual vendor</Label>
              <select id="p-vendor" className={sel} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                {opts(vendors.data?.items, 'None')}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-sale">Selling price (₹)</Label>
              <Input id="p-sale" aria-invalid={bad('p-sale')} inputMode="numeric" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} />
              {err('p-sale')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-cost">Buying price (₹)</Label>
              <Input id="p-cost" aria-invalid={bad('p-cost')} inputMode="numeric" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} />
              {err('p-cost')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-min">Low-stock level</Label>
              <Input id="p-min" aria-invalid={bad('p-min')} inputMode="decimal" value={minLevel} onChange={(e) => setMinLevel(e.target.value)} />
              {err('p-min')}
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex flex-wrap items-center gap-2 text-sm" htmlFor="p-cutting">
              Cutting
              <select id="p-cutting" className={`${sel} w-auto`} value={cutting} onChange={(e) => chooseCutting(e.target.value as CutType | '')}>
                <option value="">Not cut</option>
                <option value="LENGTH">By length (bars, profiles)</option>
                <option value="SHEET">Sheet (boards, length × width)</option>
              </select>
              {canBeCut && <span className="text-muted-foreground text-xs">Leftovers are kept as cut pieces.</span>}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={kinds}
                disabled={kinds && rows.length > 1}
                onChange={(e) => setKinds(e.target.checked)}
              />
              This product comes in kinds (size, colour, brand…)
            </label>
            {kinds && rows.length > 1 && (
              <p className="text-muted-foreground text-xs">Remove the extra kinds to turn this off.</p>
            )}
            {kinds && (
              <div className="flex items-center justify-between">
                <Label>Kinds</Label>
                <Button type="button" size="sm" variant="outline" onClick={() => setRows((r) => [...r, blankRow()])}>
                  <Plus /> Add kind
                </Button>
              </div>
            )}
            {!kinds && rows[0] && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs" htmlFor={`v-code-${rows[0].key}`}>Code</Label>
                  <Input
                    id={`v-code-${rows[0].key}`}
                    aria-invalid={bad(`v-code-${rows[0].key}`)}
                    placeholder="Made from the name"
                    value={rows[0].code}
                    maxLength={40}
                    onChange={(e) => patch(rows[0]!.key, { code: e.target.value })}
                  />
                  {err(`v-code-${rows[0].key}`)}
                </div>
                {canBeCut && (
                  <div className="sm:col-span-2">
                    <Label className="text-xs" htmlFor={`v-len-${rows[0].key}`}>{sheet ? 'Size of one sheet' : 'Length of one'}</Label>
                    <div>
                      <SizeInput key={`${cutting}-${filled}`} id={`v-len-${rows[0].key}`} label="Full size" sheet={sheet} invalid={bad(`v-len-${rows[0].key}`)} value={rows[0]} onChange={(s) => patch(rows[0]!.key, s)} />
                    </div>
                    {err(`v-len-${rows[0].key}`)}
                  </div>
                )}
                {!product && (
                  <div>
                    <Label className="text-xs" htmlFor={`v-open-${rows[0].key}`}>Opening stock</Label>
                    <Input
                      id={`v-open-${rows[0].key}`}
                      aria-invalid={bad(`v-open-${rows[0].key}`)}
                      inputMode="decimal"
                      value={rows[0].opening}
                      onChange={(e) => patch(rows[0]!.key, { opening: e.target.value })}
                    />
                    {err(`v-open-${rows[0].key}`)}
                  </div>
                )}
              </div>
            )}
            {kinds && (
            <div className="space-y-3">
              {rows.map((r, i) => (
                <fieldset key={r.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-6">
                  <legend className="text-muted-foreground px-1 text-xs">
                    Kind {i + 1}
                    {r.archived && ' (archived)'}
                  </legend>
                  <div className="sm:col-span-2">
                    <Label className="text-xs" htmlFor={`v-code-${r.key}`}>Code (unique)</Label>
                    <Input id={`v-code-${r.key}`} aria-invalid={bad(`v-code-${r.key}`)} value={r.code} maxLength={40} onChange={(e) => patch(r.key, { code: e.target.value })} />
                    {err(`v-code-${r.key}`)}
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-xs" htmlFor={`v-brand-${r.key}`}>Brand</Label>
                    <select id={`v-brand-${r.key}`} className={sel} value={r.brandId} onChange={(e) => patch(r.key, { brandId: e.target.value })}>
                      {opts(brands.data?.items, 'None')}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs" htmlFor={`v-size-${r.key}`}>Size</Label>
                    <Input id={`v-size-${r.key}`} value={r.size} maxLength={60} onChange={(e) => patch(r.key, { size: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs" htmlFor={`v-color-${r.key}`}>Colour</Label>
                    <Input id={`v-color-${r.key}`} value={r.color} maxLength={60} onChange={(e) => patch(r.key, { color: e.target.value })} />
                  </div>
                  {canBeCut && (
                    <div className="sm:col-span-6">
                      <Label className="text-xs" htmlFor={`v-len-${r.key}`}>{sheet ? 'Sheet size' : 'Full length'}</Label>
                      <div>
                        <SizeInput key={`${cutting}-${filled}`} id={`v-len-${r.key}`} label={`Kind ${i + 1}`} sheet={sheet} invalid={bad(`v-len-${r.key}`)} value={r} onChange={(s) => patch(r.key, s)} />
                      </div>
                      {err(`v-len-${r.key}`)}
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <Label className="text-xs" htmlFor={`v-dim-${r.key}`}>Dimension</Label>
                    <Input id={`v-dim-${r.key}`} value={r.dimension} maxLength={60} placeholder="e.g. 2440 × 1220 × 18 mm" onChange={(e) => patch(r.key, { dimension: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs" htmlFor={`v-price-${r.key}`}>Own price (₹)</Label>
                    <Input id={`v-price-${r.key}`} aria-invalid={bad(`v-price-${r.key}`)} inputMode="numeric" placeholder="Same" value={r.salePrice} onChange={(e) => patch(r.key, { salePrice: e.target.value })} />
                    {err(`v-price-${r.key}`)}
                  </div>
                  {!product && (
                    <div>
                      <Label className="text-xs" htmlFor={`v-open-${r.key}`}>Opening stock</Label>
                      <Input id={`v-open-${r.key}`} aria-invalid={bad(`v-open-${r.key}`)} inputMode="decimal" value={r.opening} onChange={(e) => patch(r.key, { opening: e.target.value })} />
                      {err(`v-open-${r.key}`)}
                    </div>
                  )}
                  <div className="flex items-end gap-3">
                    <ProductImageField label={`Variant ${i + 1} picture`} size="sm" current={r.current} value={r.image} onChange={(v) => patch(r.key, { image: v })} />
                    {product && r.id && (
                      <label className="text-muted-foreground flex items-center gap-1 text-xs">
                        <input type="checkbox" checked={r.archived} onChange={(e) => patch(r.key, { archived: e.target.checked })} />
                        Archived
                      </label>
                    )}
                    {rows.length > 1 && !r.id && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                        Remove
                      </Button>
                    )}
                  </div>
                </fieldset>
              ))}
            </div>
            )}
          </div>

          {needsLocation && (
            <div className="space-y-1.5">
              <Label htmlFor="p-loc">Keep the opening stock in</Label>
              <select id="p-loc" aria-invalid={bad('p-loc')} className={sel} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Pick a location</option>
                {(locations.data?.items ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.fullName}
                  </option>
                ))}
              </select>
              {err('p-loc')}
              {(locations.data?.items.length ?? 1) === 0 && (
                <p className="text-muted-foreground text-xs">Add a warehouse and a location under Masters first.</p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={cancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : product ? 'Save' : 'Add product'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
