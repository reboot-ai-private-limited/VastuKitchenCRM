'use client';

import {
  COLOUR_PARTS,
  GST_RATES,
  PRICE_GROUPS,
  PRICE_GROUP_LABEL,
  QUOTE_UNITS,
  type ColourPart,
  type PriceGroup,
  type PriceListDto,
  type QuoteColourDto,
  type QuoteUnit,
  type SavePriceListBodyDto,
} from '@vastu/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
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
  signColourUpload,
  usePriceLists,
  useSaveColours,
  useSavePriceList,
} from '@/lib/api/price-lists';
import { uploadFileToTicket } from '@/lib/upload-file';

const failed = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.');
const newId = () => Math.random().toString(36).slice(2, 10);
const select =
  'border-input bg-background h-9 rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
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

      <Colours saved={q.data.colours} />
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

  return (
    <form
      className="bg-card shadow-card space-y-5 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(
          { id, body: v },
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
          <Label htmlFor="pl-segment">Type (B2B, B2C …)</Label>
          <Input
            id="pl-segment"
            maxLength={30}
            placeholder="None"
            value={v.segment ?? ''}
            onChange={(e) => set({ segment: e.target.value || null })}
          />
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

      {PRICE_GROUPS.map((group) => (
        <fieldset key={group} className="space-y-2">
          <legend className="text-sm font-semibold">{PRICE_GROUP_LABEL[group]}</legend>
          <p className="text-muted-foreground text-xs">
            Name, unit, rate in ₹, and whether it is already on a new quotation.
          </p>
          {v.items
            .filter((i) => i.group === group)
            .map((i) => (
              <div key={i.id} className="space-y-1">
                <div className="grid grid-cols-[minmax(0,1fr)_88px_100px_auto_auto] items-center gap-2 max-sm:grid-cols-2">
                  <Input
                    aria-label="Item name"
                    className="max-sm:col-span-2"
                    required
                    maxLength={200}
                    value={i.title}
                    onChange={(e) => setItem(i.id, { title: e.target.value })}
                  />
                  <select
                    aria-label={`${i.title} unit`}
                    className={select}
                    value={i.unit}
                    onChange={(e) => setItem(i.id, { unit: e.target.value as QuoteUnit })}
                  >
                    {QUOTE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label={`${i.title} rate`}
                    inputMode="numeric"
                    value={String(i.rate)}
                    onChange={(e) => setItem(i.id, { rate: Math.max(0, whole(e.target.value)) })}
                  />
                  <label className="flex items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={i.preset}
                      onCheckedChange={(c) => setItem(i.id, { preset: c === true })}
                    />
                    Start with
                  </label>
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
                {group === 'CUBICLE' && (
                  <Textarea
                    aria-label={`${i.title} specifications`}
                    className="text-xs"
                    rows={2}
                    maxLength={1000}
                    placeholder="Specifications printed under the line"
                    value={i.description ?? ''}
                    onChange={(e) => setItem(i.id, { description: e.target.value || null })}
                  />
                )}
              </div>
            ))}
          <Button type="button" variant="outline" size="sm" onClick={() => addItem(group)}>
            <Plus /> Add item
          </Button>
        </fieldset>
      ))}

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Add or less options</legend>
        <p className="text-muted-foreground text-xs">Use a minus sign to take off.</p>
        {v.adjustments.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Option name"
              className="max-w-56"
              required
              maxLength={80}
              value={a.label}
              onChange={(e) => setAdj(a.id, { label: e.target.value })}
            />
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
                      itemIds:
                        c === true ? [...a.itemIds, i.id] : a.itemIds.filter((x) => x !== i.id),
                    })
                  }
                />
                {i.title.replace(/ with .*/, '')}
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
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            set({
              adjustments: [...v.adjustments, { id: newId(), label: '', amount: 0, itemIds: [] }],
            })
          }
        >
          <Plus /> Add option
        </Button>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="pl-terms">Terms printed on the quotation</Label>
        <Textarea
          id="pl-terms"
          rows={8}
          maxLength={5000}
          value={v.terms}
          onChange={(e) => set({ terms: e.target.value })}
        />
      </div>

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

function Colours({ saved }: { saved: QuoteColourDto[] }) {
  const [rows, setRows] = useState(saved);
  const [uploading, setUploading] = useState<string | null>(null);
  const save = useSaveColours();
  const set = (id: string, patch: Partial<QuoteColourDto>) =>
    setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  async function upload(id: string, file: File) {
    setUploading(id);
    try {
      const up = await uploadFileToTicket(await signColourUpload(), file, () => {});
      set(id, { publicId: up.publicId, imageUrl: URL.createObjectURL(file) });
    } catch (e) {
      failed(e);
    } finally {
      setUploading(null);
    }
  }

  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">Board and hardware colours</h2>
        <p className="text-muted-foreground text-xs">
          Code, name and picture, offered on cubicle quotations.
        </p>
      </div>
      <div className="space-y-2 p-3">
        {rows.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Colour for"
              className={select}
              value={c.part}
              onChange={(e) => set(c.id, { part: e.target.value as ColourPart })}
            >
              {COLOUR_PARTS.map((p) => (
                <option key={p} value={p}>
                  {p === 'BOARD' ? 'Board' : 'Hardware'}
                </option>
              ))}
            </select>
            <Input
              aria-label="Colour code"
              placeholder="Code"
              className="w-32"
              maxLength={40}
              value={c.code}
              onChange={(e) => set(c.id, { code: e.target.value })}
            />
            <Input
              aria-label="Colour name"
              placeholder="Name"
              className="w-44"
              maxLength={60}
              value={c.name}
              onChange={(e) => set(c.id, { name: e.target.value })}
            />
            {c.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.imageUrl} alt={c.code} className="size-9 rounded border object-cover" />
            )}
            <label className="text-primary cursor-pointer text-xs hover:underline">
              {uploading === c.id ? 'Uploading…' : c.publicId ? 'Change picture' : 'Add picture'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void upload(c.id, file);
                }}
              />
            </label>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${c.code}`}
              onClick={() => setRows((r) => r.filter((x) => x.id !== c.id))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setRows((r) => [
                ...r,
                { id: newId(), part: 'BOARD', code: '', name: '', publicId: null, imageUrl: null },
              ])
            }
          >
            <Plus /> Add colour
          </Button>
          <Button
            size="sm"
            disabled={save.isPending || uploading !== null || rows.some((r) => !r.code.trim())}
            onClick={() =>
              save.mutate(
                rows.map(({ imageUrl: _url, ...c }) => c),
                { onSuccess: () => toast.success('Colours saved'), onError: failed },
              )
            }
          >
            Save colours
          </Button>
        </div>
      </div>
    </section>
  );
}
