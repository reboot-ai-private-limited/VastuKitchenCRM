'use client';

import {
  AI_DESIGN_COLOURS,
  AI_DESIGN_FINISHES,
  AI_DESIGN_LAYOUTS,
  AI_DESIGN_MAX_IMAGES,
  AI_DESIGN_MAX_NOTES,
  AI_DESIGN_MAX_REFERENCES,
  AI_DESIGN_MAX_REFERENCE_CHARS,
  AI_DESIGN_MAX_SAVE_CHARS,
  AI_DESIGN_STYLES,
  type AiDesignChoicesDto,
  type GenerateAiDesignResultDto,
  type GeneratedAiImageDto,
  type LeadDto,
} from '@vastu/contracts';
import { Check, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useGenerateAiDesign, useSaveAiDesign } from '@/lib/api/ai-designs';
import { ApiError } from '@/lib/api/client';
import { useProductTypes } from '@/lib/api/product-types';
import { cn } from '@/lib/utils';

const dataUrl = (i: GeneratedAiImageDto) => `data:${i.mimeType};base64,${i.data}`;
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

type Reference = GeneratedAiImageDto & { mimeType: 'image/jpeg' | 'image/png' | 'image/webp' };

/** Shrinks a picture to a JPEG small enough to send with the request. */
async function shrink(source: Blob): Promise<Reference> {
  const bitmap = await createImageBitmap(source);
  for (let edge = 1600; edge >= 600; edge -= 200) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    // Transparent PNGs would otherwise turn black as JPEG.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1]!;
    if (data.length <= AI_DESIGN_MAX_REFERENCE_CHARS) return { mimeType: 'image/jpeg', data };
  }
  throw new Error('That picture is too large.');
}

function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-xs font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(value === o ? '' : o)}
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition-colors',
              value === o
                ? 'border-primary bg-primary text-primary-foreground'
                : 'hover:bg-muted',
            )}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function AiDesignDialog({ lead, onClose }: { lead: LeadDto; onClose: () => void }) {
  const productTypes = useProductTypes();
  const generate = useGenerateAiDesign(lead.id);
  const save = useSaveAiDesign(lead.id);
  const [productType, setProductType] = useState(lead.productsOfInterest[0] ?? 'MODULAR_KITCHEN');
  const [layout, setLayout] = useState('');
  const [colour, setColour] = useState('');
  const [finish, setFinish] = useState('');
  const [style, setStyle] = useState('');
  const [notes, setNotes] = useState('');
  const [change, setChange] = useState('');
  const [count, setCount] = useState(2);
  const [references, setReferences] = useState<Reference[]>([]);
  const [result, setResult] = useState<
    (GenerateAiDesignResultDto & { choices: AiDesignChoicesDto }) | null
  >(null);
  const [picked, setPicked] = useState<number[]>([]);
  const busy = generate.isPending || save.isPending;
  const layouts = AI_DESIGN_LAYOUTS[productType];

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    try {
      const room = AI_DESIGN_MAX_REFERENCES - references.length;
      const added = await Promise.all([...files].slice(0, room).map(shrink));
      setReferences((cur) => [...cur, ...added].slice(0, AI_DESIGN_MAX_REFERENCES));
    } catch {
      toast.error('Couldn’t read that picture. Use a JPG, PNG or WebP.');
    }
  };

  /** `from` set: change that earlier picture as `change` says. */
  const run = async (from?: GeneratedAiImageDto) => {
    const choices: AiDesignChoicesDto = {
      productType,
      layout: layouts ? layout || undefined : undefined,
      colour: colour || undefined,
      finish: finish || undefined,
      style: style || undefined,
      notes: (from ? change : notes).trim() || undefined,
    };
    try {
      const refs = from
        ? [
            await shrink(await (await fetch(dataUrl(from))).blob()),
            ...references.slice(0, AI_DESIGN_MAX_REFERENCES - 1),
          ]
        : references;
      const out = await generate.mutateAsync({
        choices,
        references: refs,
        refine: Boolean(from),
        count,
      });
      setResult({ ...out, choices });
      setPicked([]);
      setChange('');
    } catch (e) {
      toast.error(message(e));
    }
  };

  const savePicked = async () => {
    if (!result) return;
    const done: number[] = [];
    try {
      for (const i of picked) {
        const picture = result.images[i]!;
        await save.mutateAsync({
          // Some models return large PNGs: those are shrunk to fit the request.
          image:
            picture.data.length <= AI_DESIGN_MAX_SAVE_CHARS
              ? (picture as Reference)
              : await shrink(await (await fetch(dataUrl(picture))).blob()),
          choices: result.choices,
          model: result.model,
          prompt: result.prompt.slice(0, 4000),
        });
        done.push(i);
      }
      toast.success(done.length === 1 ? 'Design saved' : `${done.length} designs saved`);
      onClose();
    } catch (e) {
      // Keep what is left selected, so trying again does not save the first ones twice.
      setPicked((cur) => cur.filter((i) => !done.includes(i)));
      toast.error(e instanceof ApiError ? e.message : message(e));
    }
  };

  const close = () => {
    if (save.isPending) return;
    if (result && !window.confirm('Discard these designs? Unsaved pictures are lost.')) return;
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b p-4">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4" aria-hidden /> Create design
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-normal">
              Temporary
            </span>
          </DialogTitle>
          <DialogDescription>
            Concept pictures for {lead.name}. Not to scale: do not quote or build from them.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[360px_minmax(0,1fr)] md:overflow-hidden">
          <div className="space-y-4 border-b p-4 md:overflow-y-auto md:border-r md:border-b-0">
            <Chips
              label="Product"
              options={productTypes.options([productType]).map((t) => t.name)}
              value={productTypes.label(productType)}
              onChange={(name) => {
                const t = productTypes.types.find((x) => x.name === name);
                if (t) {
                  setProductType(t.key);
                  setLayout('');
                }
              }}
            />
            {layouts && (
              <Chips label="Layout" options={layouts} value={layout} onChange={setLayout} />
            )}
            <Chips label="Colour" options={AI_DESIGN_COLOURS} value={colour} onChange={setColour} />
            <Chips label="Finish" options={AI_DESIGN_FINISHES} value={finish} onChange={setFinish} />
            <Chips label="Style" options={AI_DESIGN_STYLES} value={style} onChange={setStyle} />

            <div className="space-y-1.5">
              <p className="text-xs font-medium">
                Sketches or site photos ({references.length}/{AI_DESIGN_MAX_REFERENCES})
              </p>
              <div className="flex flex-wrap gap-2">
                {references.map((r, i) => (
                  <div key={i} className="relative size-16">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={dataUrl(r)}
                      alt={`Reference ${i + 1}`}
                      className="size-16 rounded-lg border object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`Remove reference ${i + 1}`}
                      onClick={() => setReferences((cur) => cur.filter((_, j) => j !== i))}
                      className="bg-background absolute -top-1.5 -right-1.5 rounded-full border p-0.5 shadow-sm"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
                {references.length < AI_DESIGN_MAX_REFERENCES && (
                  <label className="hover:bg-muted text-muted-foreground flex size-16 cursor-pointer items-center justify-center rounded-lg border border-dashed">
                    <ImagePlus className="size-5" aria-hidden />
                    <span className="sr-only">Add pictures</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        void addFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
              <p className="text-muted-foreground text-xs">
                Sent to an outside AI service. Don’t include names, phone numbers or addresses.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-notes" className="text-xs font-medium">
                Notes
              </label>
              <Textarea
                id="ai-notes"
                value={notes}
                maxLength={AI_DESIGN_MAX_NOTES}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. tall unit beside the fridge, quartz counter, warm lighting"
              />
            </div>

            <Chips
              label="How many"
              options={Array.from({ length: AI_DESIGN_MAX_IMAGES }, (_, i) => String(i + 1))}
              value={String(count)}
              onChange={(v) => v && setCount(Number(v))}
            />

            <Button className="w-full" disabled={busy} onClick={() => void run()}>
              {generate.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {generate.isPending ? 'Generating…' : result ? 'Generate again' : 'Generate'}
            </Button>
          </div>

          <div className="flex min-h-72 flex-col md:overflow-hidden">
            <div className="min-h-0 flex-1 space-y-3 p-4 md:overflow-y-auto" aria-live="polite">
              {generate.isPending ? (
                <>
                  <p className="text-muted-foreground text-sm">
                    Drawing your designs. This can take a minute.
                  </p>
                  {Array.from({ length: count }, (_, i) => (
                    <div key={i} className="bg-muted aspect-4/3 animate-pulse rounded-xl" />
                  ))}
                </>
              ) : !result ? (
                <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-center">
                  <Sparkles className="size-8" aria-hidden />
                  <p className="text-sm">Pick the look on the left, then Generate.</p>
                </div>
              ) : (
                result.images.map((image, i) => {
                  const on = picked.includes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setPicked((cur) => (on ? cur.filter((x) => x !== i) : [...cur, i]))
                      }
                      className={cn(
                        'relative block w-full overflow-hidden rounded-xl border-2',
                        on ? 'border-primary' : 'border-transparent',
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={dataUrl(image)} alt={`Design ${i + 1}`} className="w-full" />
                      <span
                        className={cn(
                          'absolute top-2 right-2 flex size-7 items-center justify-center rounded-full border shadow',
                          on ? 'bg-primary text-primary-foreground' : 'bg-background/90',
                        )}
                      >
                        {on && <Check className="size-4" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {result && !generate.isPending && (
              <div className="bg-muted/50 space-y-2 border-t p-3">
                {picked.length === 1 && (
                  <div className="flex gap-2">
                    <input
                      value={change}
                      maxLength={AI_DESIGN_MAX_NOTES}
                      onChange={(e) => setChange(e.target.value)}
                      placeholder="Change the selected one, e.g. darker counter"
                      aria-label="What to change"
                      className="bg-background min-w-0 flex-1 rounded-lg border px-2.5 text-sm"
                    />
                    <Button
                      variant="outline"
                      disabled={busy || !change.trim()}
                      onClick={() => void run(result.images[picked[0]!])}
                    >
                      Change
                    </Button>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" disabled={save.isPending} onClick={close}>
                    Discard
                  </Button>
                  <Button disabled={busy || picked.length === 0} onClick={() => void savePicked()}>
                    {save.isPending && <Loader2 className="animate-spin" />}
                    {picked.length ? `Save ${picked.length}` : 'Select to save'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
