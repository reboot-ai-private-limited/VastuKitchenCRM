'use client';

import { boxText, cutsText, type BoxSize, type DeliveryDto } from '@vastu/contracts';
import { useCutPieces } from '@/lib/api/cut-pieces';
import { useMasters } from '@/lib/api/inventory';
import { boxOf, dimsTyped, sizeRow, SizeRows, type SizeRow } from './size-inputs';

type Line = DeliveryDto['lines'][number];

/** What staff say about one cut line. Nothing is filled in for them. */
export interface CutState {
  pieceIds: string[];
  leftovers: SizeRow[];
  nothingLeft: boolean;
}
export const cutState = (l: Line): CutState => ({ pieceIds: l.pieces.map((p) => p.id), leftovers: [sizeRow(l.unit)], nothingLeft: false });

/** The fields to send for this line, or what is still missing. */
export function cutBody(s: CutState): { error: string } | { body: { pieceIds: string[]; leftovers?: (BoxSize & { locationId: string })[]; nothingLeft?: boolean } } {
  const base = { pieceIds: s.pieceIds };
  if (s.nothingLeft) return { body: { ...base, nothingLeft: true } };
  const typed = s.leftovers.filter(dimsTyped);
  if (typed.length === 0) return { error: 'Type each left-over piece, or tick "Nothing left".' };
  const leftovers = [];
  for (const r of typed) {
    const size = boxOf(r);
    if (!size) return { error: 'Each left-over piece needs its size.' };
    if (!r.locationId) return { error: 'Pick where each left-over is kept.' };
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
      <p className="font-medium">Cut: {cutsText(line.cuts)}</p>
      <div className="space-y-2">
        <p className="text-xs font-medium">Left-over piece (required)</p>
        {!state.nothingLeft && (
          <SizeRows label={`Left-over of ${line.code}`} unit={line.unit} rows={state.leftovers} onChange={(leftovers) => set({ leftovers })} locations={(locations.data?.items ?? []).map((l) => ({ id: l.id, name: l.fullName ?? l.name }))} />
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={state.nothingLeft} onChange={(e) => set({ nothingLeft: e.target.checked })} /> Nothing left
        </label>
      </div>
      {pieces.length > 0 && (
        <details open={state.pieceIds.length > 0}>
          <summary className="cursor-pointer text-xs">Used an old left-over piece</summary>
          <div className="mt-1 space-y-1">
            {pieces.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={state.pieceIds.includes(p.id)} onChange={(e) => set({ pieceIds: e.target.checked ? [...state.pieceIds, p.id] : state.pieceIds.filter((x) => x !== p.id) })} />
                {p.code} · {boxText(p.size)} · {p.location}
              </label>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
