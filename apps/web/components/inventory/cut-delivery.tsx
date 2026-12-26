'use client';

import { boxText, type BoxSize, type DeliveryDto } from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { useCutPieces } from '@/lib/api/cut-pieces';
import { useMasters } from '@/lib/api/inventory';
import { boxOf, dimsTyped, sizeRow, SizeRows, type SizeRow } from './size-inputs';

type Line = DeliveryDto['lines'][number];

/** What staff say about one cut line. Nothing is filled in for them. */
export interface CutState {
  used: string;
  pieceIds: string[];
  leftovers: SizeRow[];
  nothingLeft: boolean;
}
export const cutState = (l: Line): CutState => ({ used: '', pieceIds: [], leftovers: [sizeRow(l.cutTo?.unit)], nothingLeft: false });

const cutSomething = (s: CutState) => Number(s.used) > 0 || s.pieceIds.length > 0;

/** The fields to send for this line, or what is still missing. */
export function cutBody(s: CutState): { error: string } | { body: { used: number; pieceIds: string[]; leftovers?: (BoxSize & { locationId: string })[]; nothingLeft?: boolean } } {
  const used = Number(s.used);
  if (s.used.trim() === '' || !Number.isInteger(used) || used < 0) return { error: 'Say how many whole units were cut (0 if only leftover pieces).' };
  const base = { used, pieceIds: s.pieceIds };
  if (!cutSomething(s)) return { body: base };
  if (s.nothingLeft) return { body: { ...base, nothingLeft: true } };
  const typed = s.leftovers.filter(dimsTyped);
  if (typed.length === 0) return { error: 'Type every piece that is left, or tick "Nothing left".' };
  const leftovers = [];
  for (const r of typed) {
    const size = boxOf(r);
    if (!size) return { error: 'Each leftover piece needs a length.' };
    if (!r.locationId) return { error: 'Pick where each leftover is kept.' };
    leftovers.push({ ...size, locationId: r.locationId });
  }
  return { body: { ...base, leftovers } };
}

export function CutDelivery({ line, state, onChange }: { line: Line; state: CutState; onChange: (s: CutState) => void }) {
  const free = useCutPieces({ page: 1, status: 'AVAILABLE', variantId: line.variantId });
  const locations = useMasters('location');
  const pieces = [...line.pieces, ...(free.data?.items ?? [])];
  const set = (p: Partial<CutState>) => onChange({ ...state, ...p });
  return (
    <div className="bg-muted space-y-3 rounded-md p-3 text-sm">
      <label className="flex flex-wrap items-center gap-2">
        Whole units cut
        <Input aria-label={`Whole units of ${line.code} cut`} inputMode="numeric" className="bg-background w-20" value={state.used} onChange={(e) => set({ used: e.target.value })} />
        {line.unitsAside ? <span className="text-muted-foreground text-xs">{line.unitsAside} set aside</span> : null}
      </label>
      {pieces.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium">Leftover pieces that were cut</p>
          {pieces.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={state.pieceIds.includes(p.id)} onChange={(e) => set({ pieceIds: e.target.checked ? [...state.pieceIds, p.id] : state.pieceIds.filter((x) => x !== p.id) })} />
              {p.code} · {boxText(p.size)} · {p.location}
            </label>
          ))}
        </div>
      )}
      {cutSomething(state) && (
        <div className="space-y-2">
          <p className="text-xs font-medium">What is left (required)</p>
          {!state.nothingLeft && (
            <SizeRows label={`Leftover of ${line.code}`} rows={state.leftovers} onChange={(leftovers) => set({ leftovers })} locations={(locations.data?.items ?? []).map((l) => ({ id: l.id, name: l.fullName ?? l.name }))} />
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={state.nothingLeft} onChange={(e) => set({ nothingLeft: e.target.checked })} /> Nothing left
          </label>
        </div>
      )}
    </div>
  );
}
