'use client';

import { cutFromFeet, cutToFeet, formatSize, type CutPlanDto, type CutUnit } from '@vastu/contracts';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import { useCutPlan } from '@/lib/api/cut-pieces';
import { formatQty } from '@/lib/stocks';
import { SizeInput, sizeReady, type SizeValue } from './size-inputs';

/** A box for metres or inches. What was typed is kept apart: converting on every key would rewrite "1." under the cursor. */
function UnitInput({ label, unit, value, onChange }: { label: string; unit: CutUnit; value: number | null; onChange: (feet: number | null) => void }) {
  const [text, setText] = useState(value ? String(cutFromFeet(value, unit)) : '');
  return (
    <Input aria-label={label} type="number" min={0} step="any" className="h-8 w-24" value={text} onChange={(e) => {
      setText(e.target.value);
      const n = Number(e.target.value);
      onChange(n > 0 ? cutToFeet(n, unit) || null : null);
    }} />
  );
}

/** Size of each piece on an order line, with what it takes: cut pieces first, then full bars or sheets. */
export function CutFields({
  index,
  variantId,
  sheet,
  cut,
  cutUnit,
  quantity,
  onCut,
  onSize,
}: {
  index: number;
  variantId: string;
  sheet: boolean;
  cut: SizeValue;
  cutUnit: CutUnit;
  quantity: number;
  onCut: (size: SizeValue) => void;
  /** The nearest size big enough is another one: the line moves to it, with its price. */
  onSize: (size: CutPlanDto) => void;
}) {
  const ready = sizeReady(cut, sheet);
  const length = useDebounced(ready ? cut.length : null, 300);
  const width = useDebounced(ready && sheet ? cut.width : null, 300);
  const whole = Number.isInteger(quantity) && quantity > 0;
  const plan = useCutPlan(length && (!sheet || width) && whole ? { variantId, length, ...(width ? { width } : {}), count: quantity } : null);
  const size = plan.data;
  const move = useRef(onSize);
  useEffect(() => {
    move.current = onSize;
  });
  const settled = length === cut.length && (!sheet || width === cut.width);
  useEffect(() => {
    if (size && size.variantId !== variantId && settled) move.current(size);
  }, [size, variantId, settled]);
  const name = `Cut ${index + 1}`;
  const unitName = sheet ? 'sheet' : 'bar';

  return (
    <div className="mt-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {sheet ? 'Cut size' : 'Cut length'} {cutUnit !== 'ft' && `(${cutUnit})`}
        {cutUnit === 'ft' ? (
          <SizeInput label={name} sheet={sheet} value={cut} onChange={onCut} />
        ) : (
          <>
            <UnitInput label={`${name} length`} unit={cutUnit} value={cut.length} onChange={(length) => onCut({ ...cut, length })} />
            {sheet && (
              <>
                ×
                <UnitInput label={`${name} width`} unit={cutUnit} value={cut.width} onChange={(width) => onCut({ ...cut, width })} />
              </>
            )}
          </>
        )}
      </div>
      {ready && !whole && <p role="alert" className="text-destructive text-xs">Enter a whole number of pieces.</p>}
      {ready && plan.isError && <p role="alert" className="text-destructive text-xs">{plan.error.message}</p>}
      {ready && size && whole && (
        <p className="text-muted-foreground text-xs">
          {size.fromPieces ? `${size.fromPieces} from cut pieces` : 'No cut piece fits'}
          {size.bars ? `, ${size.bars} full ${unitName}${size.bars > 1 ? 's' : ''} (${formatSize({ length: size.barLength, width: size.barWidth })})` : `, no full ${unitName} needed`}.
          {size.bars > size.freeBars && ` Only ${formatQty(size.freeBars)} ${unitName}${size.freeBars === 1 ? '' : 's'} free; the rest waits for stock.`}
        </p>
      )}
    </div>
  );
}
