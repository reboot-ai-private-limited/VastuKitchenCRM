'use client';

import {
  GST_RATES,
  STANDARD_MM,
  type PriceGroup,
  type PriceListDto,
  type QuoteChoiceDto,
  type QuoteOptionDto,
  type SavePriceListBodyDto,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { cleanTerms, TermsList } from '@/components/common/terms-list';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  title
    .replace(/^Toilet cubicle with (\w+) .*$/i, '$1 cubicle')
    .replace(/ with .*$/i, '');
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
  const [open, setOpen] = useState<{ id: string | null; from: SavePriceListBodyDto } | null>(null);
  if (q.isPending) return <Skeleton className="h-60 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-5">
      <section className="bg-card shadow-card overflow-hidden rounded-xl border">
        <div className="bg-muted/70 border-b px-4 py-2.5">
          <h2 className="text-sm font-semibold">Cubicle price lists</h2>
          <p className="text-muted-foreground text-xs">
            They fill in a new quotation, where every line can still be changed. Quotations already
            made keep their prices.
          </p>
        </div>
        <ul className="divide-y">
          {q.data.lists.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
              <span className="font-medium">{l.name}</span>
              <span className="text-muted-foreground text-xs">
                {[l.country, l.segment, l.archived ? 'Archived' : null].filter(Boolean).join(' · ')}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                onClick={() => setOpen({ id: l.id, from: bodyOf(l) })}
              >
                Edit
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

      {open && (
        <ListForm
          // A fresh form for each list opened.
          key={open.id ?? open.from.name}
          id={open.id}
          initial={open.from}
          onClose={() => setOpen(null)}
        />
      )}

      <Choices saved={q.data.choices} />
    </div>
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
    <form
      className="bg-card shadow-card space-y-5 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(
          { id, body: { ...v, terms: cleanTerms(v.terms) } },
          {
            onSuccess: () => {
              toast.success('Price list saved');
              onClose();
            },
            onError: failed,
          },
        );
      }}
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

      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save price list'}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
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

function Choices({ saved }: { saved: QuoteChoiceDto[] }) {
  const [rows, setRows] = useState(saved);
  const [uploading, setUploading] = useState<string | null>(null);
  const save = useSaveChoices();
  const set = (id: string, patch: Partial<QuoteChoiceDto>) =>
    setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const setOption = (id: string, optionId: string, patch: Partial<QuoteOptionDto>) =>
    setRows((r) =>
      r.map((x) =>
        x.id === id
          ? { ...x, options: x.options.map((o) => (o.id === optionId ? { ...o, ...patch } : o)) }
          : x,
      ),
    );

  async function upload(id: string, optionId: string, file: File) {
    setUploading(optionId);
    try {
      const up = await uploadFileToTicket(await signPictureUpload(), file, () => {});
      setOption(id, optionId, { publicId: up.publicId, imageUrl: URL.createObjectURL(file) });
    } catch (e) {
      failed(e);
    } finally {
      setUploading(null);
    }
  }
  const unnamed = rows.some((c) => !c.name.trim() || c.options.some((o) => !o.code.trim()));

  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">Choices on a quotation line</h2>
        <p className="text-muted-foreground text-xs">
          Colour, lock type or anything else, with suggestions. Another value can always be typed.
        </p>
      </div>
      <div className="space-y-4 p-3">
        {rows.map((c) => (
          <div key={c.id} className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Choice name"
                placeholder="e.g. Lock type"
                className="max-w-56 font-medium"
                maxLength={40}
                value={c.name}
                onChange={(e) => set(c.id, { name: e.target.value })}
              />
              <label className="flex items-center gap-1.5 text-xs">
                <Checkbox
                  checked={c.always}
                  onCheckedChange={(v) => set(c.id, { always: v === true })}
                />
                Print “Not selected” when blank
              </label>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto"
                aria-label={`Remove ${c.name}`}
                onClick={() => setRows((r) => r.filter((x) => x.id !== c.id))}
              >
                <Trash2 />
              </Button>
            </div>
            {c.options.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 pl-3">
                <Input
                  aria-label={`${c.name} option`}
                  placeholder="Option or code"
                  className="w-36"
                  maxLength={40}
                  value={o.code}
                  onChange={(e) => setOption(c.id, o.id, { code: e.target.value })}
                />
                <Input
                  aria-label={`${c.name} option name`}
                  placeholder="Name (optional)"
                  className="w-44"
                  maxLength={60}
                  value={o.name}
                  onChange={(e) => setOption(c.id, o.id, { name: e.target.value })}
                />
                {o.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.imageUrl} alt="" className="size-9 rounded border object-cover" />
                )}
                <label className="text-primary cursor-pointer text-xs hover:underline">
                  {uploading === o.id
                    ? 'Uploading…'
                    : o.publicId
                      ? 'Change picture'
                      : 'Add picture'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void upload(c.id, o.id, file);
                    }}
                  />
                </label>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${o.code}`}
                  onClick={() => set(c.id, { options: c.options.filter((x) => x.id !== o.id) })}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                set(c.id, {
                  options: [
                    ...c.options,
                    { id: newId(), code: '', name: '', publicId: null, imageUrl: null },
                  ],
                })
              }
            >
              <Plus /> Add option
            </Button>
          </div>
        ))}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setRows((r) => [...r, { id: newId(), name: '', always: false, options: [] }])
            }
          >
            <Plus /> Add choice
          </Button>
          <Button
            size="sm"
            disabled={save.isPending || uploading !== null || unnamed}
            onClick={() =>
              save.mutate(
                rows.map((c) => ({
                  ...c,
                  options: c.options.map(({ imageUrl: _url, ...o }) => o),
                })),
                { onSuccess: () => toast.success('Choices saved'), onError: failed },
              )
            }
          >
            Save choices
          </Button>
        </div>
      </div>
    </section>
  );
}
