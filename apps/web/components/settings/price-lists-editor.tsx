'use client';

import {
  GST_RATES,
  STANDARD_MM,
  cleanTerms,
  type PriceGroup,
  type PriceListDto,
  type QuoteChoiceDto,
  type QuoteOptionDto,
  type SavePriceListBodyDto,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TermsList } from '@/components/common/terms-list';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useCountries } from '@/lib/api/countries';
import {
  signPictureUpload,
  usePriceLists,
  useSaveChoices,
  useSavePriceList,
} from '@/lib/api/price-lists';
import { uploadFileToTicket } from '@/lib/upload-file';

const failed = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.');
const newId = () => Math.random().toString(36).slice(2, 10);
const select =
  'border-input bg-background h-9 rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
/** "Toilet cubicle with SS hardware and profile" → "SS cubicle", for the tick boxes. */
const shortName = (title: string) =>
  title.replace(/^Toilet cubicle with (\w+) .*$/i, '$1 cubicle').replace(/ with .*$/i, '');
const whole = (s: string) => {
  const v = Math.round(Number(s.replace(/,/g, '')));
  return Number.isFinite(v) ? v : 0;
};

const bodyOf = ({ id: _id, ...body }: PriceListDto): SavePriceListBodyDto => body;
const blank = (): SavePriceListBodyDto => ({
  name: '',
  country: 'IN',
  segment: null,
  gstPercent: 0,
  terms: '',
  items: [],
  adjustments: [],
  archived: false,
});

/** Settings → Cubicle price lists: one list per country and B2B/B2C, plus the colour library. */
export function PriceListsEditor() {
  const q = usePriceLists();
  // null: nothing open. An id, or 'new' with the values to start from.
  const [open, setOpen] = useState<{
    id: string | null;
    from: SavePriceListBodyDto;
    ratesOnly?: boolean;
  } | null>(null);
  if (q.isPending) return <Skeleton className="h-60 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-5">
      <section className="bg-card shadow-card overflow-hidden rounded-xl border">
        <div className="bg-muted/70 border-b px-4 py-2.5">
          <h2 className="text-sm font-semibold">Cubicle price lists</h2>
          <p className="text-muted-foreground text-xs">
            Rate changes apply to new quotations only. Use Manage for products, GST and terms.
          </p>
        </div>
        <ul className="divide-y">
          {q.data.lists.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
              <span className="font-medium">{l.name}</span>
              <span className="text-muted-foreground text-xs">
                {[l.country, l.segment, l.gstPercent + '% GST', l.archived ? 'Archived' : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <Button
                size="sm"
                className="ml-auto"
                onClick={() => setOpen({ id: l.id, from: bodyOf(l), ratesOnly: true })}
              >
                Edit rates
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOpen({ id: l.id, from: bodyOf(l) })}
              >
                Manage
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setOpen({
                    id: null,
                    from: { ...bodyOf(l), name: `${l.name} copy`, segment: null, archived: false },
                  })
                }
              >
                Copy
              </Button>
            </li>
          ))}
        </ul>
        <div className="border-t p-3">
          <Button size="sm" variant="outline" onClick={() => setOpen({ id: null, from: blank() })}>
            <Plus /> New price list
          </Button>
        </div>
      </section>

      {open?.ratesOnly && open.id ? (
        <RateForm id={open.id} initial={open.from} onClose={() => setOpen(null)} />
      ) : (
        open && (
          <ListForm
            // A fresh form for each list opened.
            key={open.id ?? open.from.name}
            id={open.id}
            initial={open.from}
            onClose={() => setOpen(null)}
          />
        )
      )}

      <Choices saved={q.data.choices} />
    </div>
  );
}

/** A form in a pop-up: the fields scroll, Save and Cancel stay, and unsaved changes are asked about. */
function FormDialog({
  title,
  description,
  dirty,
  saving,
  blocked,
  onSave,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  dirty: boolean;
  saving: boolean;
  blocked?: boolean;
  onSave: (form: HTMLFormElement) => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const close = () => {
    if (!dirty || window.confirm('Discard your changes?')) onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b p-4">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(e.currentTarget);
          }}
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">{children}</div>
          <div className="flex justify-end gap-2 border-t p-3">
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || blocked}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RateForm({
  id,
  initial,
  onClose,
}: {
  id: string;
  initial: SavePriceListBodyDto;
  onClose: () => void;
}) {
  const save = useSavePriceList();
  const [dirty, setDirty] = useState(false);
  const row = (key: string, title: string, detail: string, value: number, adjustment = false) => (
    <label key={key} className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="min-w-0 break-words">
        {title}
        <span className="text-muted-foreground block text-xs">{detail}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span aria-hidden className="text-muted-foreground">
          ₹
        </span>
        <Input
          name={key}
          type="number"
          required
          step={1}
          min={adjustment ? -10000000 : 0}
          max={adjustment ? 10000000 : 100000000}
          defaultValue={value}
          onChange={() => setDirty(true)}
          className="w-28 text-right tabular-nums"
        />
      </span>
    </label>
  );
  const items = (group: PriceGroup) =>
    initial.items
      .filter((i) => i.group === group)
      .map((i) =>
        row('item-' + i.id, i.title, i.unit === 'nos' ? 'Each' : 'Per ' + i.unit, i.rate),
      );
  const parts = items('HARDWARE');
  const charges = items('CHARGE');
  const products = items('CUBICLE');
  return (
    <FormDialog
      title={initial.name + ' rates'}
      description={`GST ${initial.gstPercent}% · Changes apply to new quotations only.`}
      dirty={dirty}
      blocked={!dirty}
      saving={save.isPending}
      onClose={onClose}
      onSave={(form) => {
        const data = new FormData(form);
        const body = {
          ...initial,
          items: initial.items.map((i) => ({ ...i, rate: Number(data.get('item-' + i.id)) })),
          adjustments: initial.adjustments.map((a, index) => ({
            ...a,
            amount: Number(data.get('adjustment-' + index)),
          })),
        };
        save.mutate(
          { id, body },
          {
            onSuccess: () => {
              toast.success('Rates saved');
              onClose();
            },
            onError: failed,
          },
        );
      }}
    >
      {products.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold">Base prices ({STANDARD_MM} mm)</h3>
          <div className="divide-y">{products}</div>
        </section>
      )}
      {initial.adjustments.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold">Thickness and extras</h3>
          <p className="text-muted-foreground text-xs">
            Enter the change to the base price. Use a minus sign for a discount.
          </p>
          <div className="divide-y">
            {initial.adjustments.map((a, index) => {
              const scope = initial.items
                .filter((i) => a.itemIds.includes(i.id))
                .map((i) => shortName(i.title))
                .join(', ');
              return row(
                'adjustment-' + index,
                a.label,
                scope || 'No products selected',
                a.amount,
                true,
              );
            })}
          </div>
        </section>
      )}
      {charges.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold">Installation and other charges</h3>
          <div className="divide-y">{charges}</div>
        </section>
      )}
      {parts.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Spare parts ({parts.length})
          </summary>
          <div className="divide-y">{parts}</div>
        </details>
      )}
    </FormDialog>
  );
}

function ListForm({
  id,
  initial,
  onClose,
}: {
  id: string | null;
  initial: SavePriceListBodyDto;
  onClose: () => void;
}) {
  const [v, setV] = useState(initial);
  const countries = useCountries();
  const save = useSavePriceList();
  const set = (patch: Partial<SavePriceListBodyDto>) => setV((x) => ({ ...x, ...patch }));
  const setItem = (itemId: string, patch: Partial<PriceListDto['items'][number]>) =>
    set({ items: v.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) });
  const setAdj = (adjId: string, patch: Partial<PriceListDto['adjustments'][number]>) =>
    set({ adjustments: v.adjustments.map((a) => (a.id === adjId ? { ...a, ...patch } : a)) });
  const addItem = (group: PriceGroup) =>
    set({
      items: [
        ...v.items,
        {
          id: newId(),
          group,
          title: '',
          description: null,
          unit: 'nos',
          rate: 0,
          preset: false,
        },
      ],
    });
  const cubicles = v.items.filter((i) => i.group === 'CUBICLE');
  const addAdjustment = (mm: number | null) =>
    set({
      adjustments: [
        ...v.adjustments,
        { id: newId(), label: mm ? `${mm} mm board` : '', amount: 0, itemIds: [], mm },
      ],
    });
  const itemRow = (i: PriceListDto['items'][number]) => (
    <div key={i.id} className="space-y-1">
      <div className="grid grid-cols-[minmax(0,1fr)_110px_auto] items-center gap-2">
        <Input
          aria-label="Item name"
          required
          maxLength={200}
          value={i.title}
          onChange={(e) => setItem(i.id, { title: e.target.value })}
        />
        <Input
          aria-label={`${i.title} price`}
          inputMode="numeric"
          className="text-right"
          value={String(i.rate)}
          onChange={(e) => setItem(i.id, { rate: Math.max(0, whole(e.target.value)) })}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${i.title}`}
          onClick={() =>
            set({
              items: v.items.filter((x) => x.id !== i.id),
              adjustments: v.adjustments.map((a) => ({
                ...a,
                itemIds: a.itemIds.filter((x) => x !== i.id),
              })),
            })
          }
        >
          <Trash2 />
        </Button>
      </div>
      {i.group === 'CUBICLE' && (
        <details>
          <summary className="text-muted-foreground cursor-pointer text-xs">Specification</summary>
          <Textarea
            aria-label={`${i.title} specification`}
            className="mt-1 text-xs"
            rows={3}
            maxLength={1000}
            value={i.description ?? ''}
            onChange={(e) => setItem(i.id, { description: e.target.value || null })}
          />
        </details>
      )}
    </div>
  );
  const adjustmentRow = (a: PriceListDto['adjustments'][number]) => (
    <div key={a.id} className="flex flex-wrap items-center gap-2">
      {a.mm === null ? (
        <Input
          aria-label="Extra name"
          className="max-w-56"
          required
          maxLength={80}
          value={a.label}
          onChange={(e) => setAdj(a.id, { label: e.target.value })}
        />
      ) : (
        <span className="flex items-center gap-1.5 text-sm">
          <Input
            aria-label="Thickness in mm"
            inputMode="numeric"
            className="w-20"
            value={String(a.mm)}
            onChange={(e) => {
              const mm = Math.min(100, Math.max(1, whole(e.target.value)));
              setAdj(a.id, { mm, label: `${mm} mm board` });
            }}
          />
          mm
        </span>
      )}
      <AmountInput
        label={`${a.label} amount`}
        value={a.amount}
        onChange={(amount) => setAdj(a.id, { amount })}
      />
      {cubicles.map((i) => (
        <label key={i.id} className="flex items-center gap-1.5 text-xs">
          <Checkbox
            checked={a.itemIds.includes(i.id)}
            onCheckedChange={(c) =>
              setAdj(a.id, {
                itemIds: c === true ? [...a.itemIds, i.id] : a.itemIds.filter((x) => x !== i.id),
              })
            }
          />
          {shortName(i.title)}
        </label>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Remove ${a.label}`}
        onClick={() => set({ adjustments: v.adjustments.filter((x) => x.id !== a.id) })}
      >
        <Trash2 />
      </Button>
    </div>
  );

  return (
    <FormDialog
      title={id ? `Edit ${initial.name}` : 'New price list'}
      description="Quotations already made keep their prices."
      dirty={JSON.stringify(v) !== JSON.stringify(initial)}
      saving={save.isPending}
      onClose={onClose}
      onSave={() =>
        save.mutate(
          { id, body: { ...v, terms: cleanTerms(v.terms) } },
          {
            onSuccess: () => {
              toast.success('Price list saved');
              onClose();
            },
            onError: failed,
          },
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="pl-name">Name</Label>
          <Input
            id="pl-name"
            required
            maxLength={80}
            value={v.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pl-country">Country</Label>
          <select
            id="pl-country"
            className={`${select} w-full`}
            value={v.country}
            onChange={(e) => set({ country: e.target.value })}
          >
            {(countries.data ?? [])
              .filter((c) => !c.archived || c.code === v.country)
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pl-segment">Type</Label>
          <select
            id="pl-segment"
            className={`${select} w-full`}
            value={v.segment ?? ''}
            onChange={(e) => set({ segment: e.target.value || null })}
          >
            <option value="">All</option>
            {[...new Set(['B2B', 'B2C', ...(v.segment ? [v.segment] : [])])].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pl-gst">GST</Label>
          <select
            id="pl-gst"
            className={`${select} w-full`}
            value={v.gstPercent}
            onChange={(e) => set({ gstPercent: Number(e.target.value) })}
          >
            {[...new Set([...GST_RATES, v.gstPercent])].map((g) => (
              <option key={g} value={g}>
                {g}%
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Prices (₹)</legend>
        {v.items.filter((i) => i.group !== 'HARDWARE').map(itemRow)}
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => addItem('CUBICLE')}>
            <Plus /> Add product
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => addItem('CHARGE')}>
            <Plus /> Add charge
          </Button>
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Board thickness</legend>
        <p className="text-muted-foreground text-xs">
          Prices above are for {STANDARD_MM} mm. Add what another thickness costs extra.
        </p>
        {v.adjustments.filter((a) => a.mm !== null).map(adjustmentRow)}
        <Button type="button" variant="outline" size="sm" onClick={() => addAdjustment(18)}>
          <Plus /> Add thickness
        </Button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Extras</legend>
        <p className="text-muted-foreground text-xs">
          Tick boxes on a quotation line. Use a minus sign to reduce the price.
        </p>
        {v.adjustments.filter((a) => a.mm === null).map(adjustmentRow)}
        <Button type="button" variant="outline" size="sm" onClick={() => addAdjustment(null)}>
          <Plus /> Add extra
        </Button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Terms</legend>
        <p className="text-muted-foreground text-xs">
          Tax, delivery, payment and anything else. They come filled in on a quotation.
        </p>
        <TermsList value={v.terms} onChange={(terms) => set({ terms })} />
      </fieldset>

      <details>
        <summary className="cursor-pointer text-sm font-semibold">Spare parts</summary>
        <div className="mt-2 space-y-2">
          {v.items.filter((i) => i.group === 'HARDWARE').map(itemRow)}
          <Button type="button" variant="outline" size="sm" onClick={() => addItem('HARDWARE')}>
            <Plus /> Add part
          </Button>
        </div>
      </details>

      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={v.archived} onCheckedChange={(c) => set({ archived: c === true })} />
        Archived (not offered on new quotations)
      </label>
    </FormDialog>
  );
}

/** Whole rupees that may be negative: keeps a lone "-" while it is being typed. */
function AmountInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState(String(value));
  return (
    <Input
      aria-label={label}
      className="w-28"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(whole(e.target.value));
      }}
    />
  );
}

/** The choices offered on a line, each edited in its own pop-up. */
function Choices({ saved }: { saved: QuoteChoiceDto[] }) {
  const [open, setOpen] = useState<QuoteChoiceDto | null>(null);
  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">Choices on a quotation line</h2>
        <p className="text-muted-foreground text-xs">
          Colour, lock type or anything else, with suggestions. Another value can always be typed.
        </p>
      </div>
      <ul className="divide-y">
        {saved.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
            <span className="font-medium">{c.name}</span>
            <span className="text-muted-foreground min-w-0 truncate text-xs">
              {c.options.map((o) => o.code).join(', ') || 'No options yet'}
            </span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setOpen(c)}>
              Edit
            </Button>
          </li>
        ))}
      </ul>
      <div className="border-t p-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setOpen({ id: newId(), name: '', always: false, options: [] })}
        >
          <Plus /> Add choice
        </Button>
      </div>
      {open && (
        <ChoiceForm key={open.id} saved={saved} initial={open} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

function ChoiceForm({
  saved,
  initial,
  onClose,
}: {
  saved: QuoteChoiceDto[];
  initial: QuoteChoiceDto;
  onClose: () => void;
}) {
  const [c, setC] = useState(initial);
  const [uploading, setUploading] = useState<string | null>(null);
  const save = useSaveChoices();
  const exists = saved.some((x) => x.id === initial.id);
  const setOption = (id: string, patch: Partial<QuoteOptionDto>) =>
    setC((x) => ({ ...x, options: x.options.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));

  async function upload(optionId: string, file: File) {
    setUploading(optionId);
    try {
      const up = await uploadFileToTicket(await signPictureUpload(), file, () => {});
      setOption(optionId, { publicId: up.publicId, imageUrl: URL.createObjectURL(file) });
    } catch (e) {
      failed(e);
    } finally {
      setUploading(null);
    }
  }
  /** The whole list is saved at once: this one replaced, added or taken out. */
  const store = (next: QuoteChoiceDto[], message: string) =>
    save.mutate(
      next.map((x) => ({ ...x, options: x.options.map(({ imageUrl: _url, ...o }) => o) })),
      {
        onSuccess: () => {
          toast.success(message);
          onClose();
        },
        onError: failed,
      },
    );

  return (
    <FormDialog
      title={exists ? `Edit ${initial.name}` : 'New choice'}
      dirty={JSON.stringify(c) !== JSON.stringify(initial)}
      saving={save.isPending}
      blocked={uploading !== null}
      onClose={onClose}
      onSave={() =>
        store(exists ? saved.map((x) => (x.id === c.id ? c : x)) : [...saved, c], 'Choice saved')
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="ch-name">Name</Label>
        <Input
          id="ch-name"
          placeholder="e.g. Lock type"
          required
          maxLength={40}
          value={c.name}
          onChange={(e) => setC({ ...c, name: e.target.value })}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={c.always} onCheckedChange={(v) => setC({ ...c, always: v === true })} />
        Print “Not selected” when blank
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Options</legend>
        {c.options.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Option or code"
              placeholder="Option or code"
              className="w-36"
              required
              maxLength={40}
              value={o.code}
              onChange={(e) => setOption(o.id, { code: e.target.value })}
            />
            <Input
              aria-label="Option name"
              placeholder="Name (optional)"
              className="w-44"
              maxLength={60}
              value={o.name}
              onChange={(e) => setOption(o.id, { name: e.target.value })}
            />
            {o.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.imageUrl} alt="" className="size-9 rounded border object-cover" />
            )}
            <label className="text-primary cursor-pointer text-xs hover:underline">
              {uploading === o.id ? 'Uploading…' : o.publicId ? 'Change picture' : 'Add picture'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void upload(o.id, file);
                }}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${o.code || 'option'}`}
              onClick={() => setC({ ...c, options: c.options.filter((x) => x.id !== o.id) })}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setC({
              ...c,
              options: [
                ...c.options,
                { id: newId(), code: '', name: '', publicId: null, imageUrl: null },
              ],
            })
          }
        >
          <Plus /> Add option
        </Button>
      </fieldset>
      {exists && (
        <button
          type="button"
          className="text-danger text-sm hover:underline"
          disabled={save.isPending}
          onClick={() => {
            if (window.confirm(`Delete the choice “${initial.name}”?`))
              store(
                saved.filter((x) => x.id !== initial.id),
                'Choice deleted',
              );
          }}
        >
          Delete this choice
        </button>
      )}
    </FormDialog>
  );
}
