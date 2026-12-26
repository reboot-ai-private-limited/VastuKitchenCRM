'use client';

import { cutFromFeet, cutToFeet, type CutPlanDto, type CutUnit } from '@vastu/contracts';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import { useCutPlan } from '@/lib/api/cut-pieces';
import { formatQty } from '@/lib/stocks';

/** Length per piece on an order line, with what it takes: cut pieces first, then full bars. */
export function CutFields({
  index,
  variantId,
  cutLength,
  cutUnit,
  quantity,
  onLength,
  onSize,
}: {
  index: number;
  variantId: string;
  cutLength: number | null;
  cutUnit: CutUnit;
  quantity: number;
  onLength: (n: number | null) => void;
  /** The nearest size long enough is another one: the line moves to it, with its price. */
  onSize: (size: CutPlanDto) => void;
}) {
  // What was typed, kept apart: converting on every key would rewrite "1." under the cursor.
  const [text, setText] = useState(cutLength ? String(cutFromFeet(cutLength, cutUnit)) : '');
  const asked = useDebounced(cutLength, 300);
  const whole = Number.isInteger(quantity) && quantity > 0;
  const plan = useCutPlan(asked && whole ? { variantId, length: asked, count: quantity } : null);
  const size = plan.data;
  const move = useRef(onSize);
  useEffect(() => {
    move.current = onSize;
  });
  useEffect(() => {
    if (size && size.variantId !== variantId && asked === cutLength) move.current(size);
  }, [size, variantId, asked, cutLength]);

  return (
    <div className="mt-2 space-y-1">
      <label className="flex items-center gap-2 text-xs">
        Cut length ({cutUnit})
        <Input aria-label={`Cut length ${index + 1}`} type="number" min={0} step="any" className="h-8 w-24" value={text} onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          onLength(n > 0 ? cutToFeet(n, cutUnit) || null : null);
        }} />
      </label>
      {!!cutLength && !whole && <p role="alert" className="text-destructive text-xs">Enter a whole number of pieces.</p>}
      {!!cutLength && plan.isError && <p role="alert" className="text-destructive text-xs">{plan.error.message}</p>}
      {!!cutLength && size && whole && (
        <p className="text-muted-foreground text-xs">
          {size.fromPieces ? `${size.fromPieces} from cut pieces` : 'No cut piece fits'}
          {size.bars ? `, ${size.bars} full bar${size.bars > 1 ? 's' : ''} (${formatQty(size.barLength)} ft)` : ', no full bar needed'}.
          {size.bars > size.freeBars && ` Only ${formatQty(size.freeBars)} bar${size.freeBars === 1 ? '' : 's'} free; the rest waits for stock.`}
        </p>
      )}
    </div>
  );
}
