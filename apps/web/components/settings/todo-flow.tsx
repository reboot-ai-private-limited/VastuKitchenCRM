'use client';

import type { MasterTodoDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { ROLE_LABEL } from '@/lib/hr';
import { columnsOf, lanesOf, visibleEdges, type Edge } from '@/lib/todo-flow';
import { cn } from '@/lib/utils';

const CARD = 176;
const GAP = 48;
const ROW_GAP = 56;

interface Box {
  left: number;
  right: number;
  mid: number;
  rowTop: number;
}
interface Line extends Edge {
  d: string;
  plus: { x: number; y: number };
}

/** A curve to the next column; anything further goes round through the space above the target row. */
function route(a: Box, b: Box, adjacent: boolean): Pick<Line, 'd' | 'plus'> {
  if (adjacent) {
    const c = (b.left - a.right) / 2;
    return {
      d: `M${a.right} ${a.mid} C${a.right + c} ${a.mid} ${b.left - c} ${b.mid} ${b.left} ${b.mid}`,
      plus: { x: a.right + c, y: (a.mid + b.mid) / 2 },
    };
  }
  const x1 = a.right + GAP / 2;
  const x2 = b.left - GAP / 2;
  const y = b.rowTop - ROW_GAP / 2;
  const r = 10;
  const down1 = y > a.mid ? 1 : -1;
  const across = x2 > x1 ? 1 : -1;
  return {
    d: [
      `M${a.right} ${a.mid}`,
      `H${x1 - r}`,
      `Q${x1} ${a.mid} ${x1} ${a.mid + r * down1}`,
      `V${y - r * down1}`,
      `Q${x1} ${y} ${x1 + r * across} ${y}`,
      `H${x2 - r * across}`,
      `Q${x2} ${y} ${x2} ${y + r}`,
      `V${b.mid - r}`,
      `Q${x2} ${b.mid} ${x2 + r} ${b.mid}`,
      `H${b.left}`,
    ].join(' '),
    plus: { x: x1, y: a.mid },
  };
}

/**
 * The master list as cards joined by strings, read left to right and then on the next row. Cards that
 * can run together are stacked. On a narrow screen they simply stack top to bottom.
 */
export function TodoFlow({
  items,
  selected,
  onSelect,
  onInsert,
  onParallel,
}: {
  items: MasterTodoDto[];
  selected: string | null;
  onSelect: (key: string) => void;
  onInsert: (edge: Edge) => void;
  onParallel: (sibling: MasterTodoDto) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const active = hover ?? selected;

  const columns = columnsOf(items);
  const lanes = lanesOf(columns);
  const perRow = Math.max(1, Math.floor(width / (CARD + GAP)));
  const narrow = perRow < 2;
  const rows = Array.from({ length: Math.ceil(columns.length / perRow) }, (_, r) =>
    columns.slice(r * perRow, (r + 1) * perRow),
  );

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.clientWidth);
      const origin = el.getBoundingClientRect();
      const boxes = new Map<string, Box & { column: number }>();
      el.querySelectorAll<HTMLElement>('[data-key]').forEach((card) => {
        const r = card.getBoundingClientRect();
        const row = card.closest('[data-row]')!.getBoundingClientRect();
        boxes.set(card.dataset['key']!, {
          left: r.left - origin.left,
          right: r.right - origin.left,
          mid: r.top - origin.top + r.height / 2,
          rowTop: row.top - origin.top,
          column: Number(card.dataset['column']),
        });
      });
      // The drawn links, plus every direct link of the card being looked at.
      const edges = visibleEdges(items);
      for (const item of items)
        for (const from of item.waitsFor)
          if (
            (item.key === active || from === active) &&
            !edges.some((e) => e.from === from && e.to === item.key)
          )
            edges.push({ from, to: item.key });
      setLines(
        edges.flatMap((e) => {
          const a = boxes.get(e.from);
          const b = boxes.get(e.to);
          if (!a || !b) return [];
          const adjacent = b.column === a.column + 1 && a.rowTop === b.rowTop;
          return [{ ...e, ...route(a, b, adjacent) }];
        }),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [items, active, width]);

  const lit = (e: Edge) => e.from === active || e.to === active;

  return (
    <div ref={root} className="relative" style={{ paddingInline: narrow ? 0 : GAP / 2 }}>
      {!narrow && (
        <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
          {[...lines]
            .sort((a, b) => Number(lit(a)) - Number(lit(b)))
            .map((l) => (
              <path
                key={`${l.from}-${l.to}`}
                d={l.d}
                fill="none"
                strokeWidth={lit(l) ? 2.5 : 1.5}
                className={cn(
                  'transition-colors',
                  lit(l) ? 'stroke-primary' : active ? 'stroke-border' : 'stroke-primary/35',
                )}
              />
            ))}
        </svg>
      )}

      <div className="flex flex-col" style={{ rowGap: narrow ? 24 : ROW_GAP }}>
        {rows.map((row, r) => (
          <div
            key={r}
            data-row
            className={cn(narrow ? 'flex flex-col gap-6' : 'grid items-start')}
            style={
              narrow
                ? undefined
                : { gridTemplateColumns: `repeat(${perRow}, ${CARD}px)`, columnGap: GAP, rowGap: 8 }
            }
          >
            {row.map((column, c) => (
              <div key={column[0]!.key} className={narrow ? 'flex flex-col gap-2' : 'contents'}>
                {column.map((i) => (
                  <button
                    key={i.key}
                    type="button"
                    data-key={i.key}
                    data-column={r * perRow + c}
                    onClick={() => onSelect(i.key)}
                    onPointerEnter={() => setHover(i.key)}
                    onPointerLeave={() => setHover(null)}
                    style={
                      narrow ? undefined : { gridColumn: c + 1, gridRow: lanes.get(i.key)! + 1 }
                    }
                    className={cn(
                      'bg-card shadow-card hover:border-primary focus-visible:ring-ring relative rounded-xl border p-3 text-left outline-none transition focus-visible:ring-2',
                      i.highImpact && 'border-l-danger border-l-4',
                      i.key === active && 'border-primary ring-primary/20 ring-4',
                    )}
                  >
                    <span className="block text-sm leading-snug font-semibold">
                      {i.title || 'Untitled'}
                    </span>
                    <span className="text-muted-foreground mt-1 block text-xs">
                      {ROLE_LABEL[i.team]}
                      {i.dueDays !== null && ` · ${i.dueDays}d`}
                    </span>
                    {(i.highImpact || i.needsFile || i.money) && (
                      <span className="mt-2 flex flex-wrap gap-1 text-[0.625rem] font-medium">
                        {i.highImpact && (
                          <span className="bg-danger-soft text-danger rounded-full px-1.5 py-0.5">
                            High impact
                          </span>
                        )}
                        {i.needsFile && (
                          <span className="bg-neutral-soft text-neutral rounded-full px-1.5 py-0.5">
                            File
                          </span>
                        )}
                        {i.money && (
                          <span className="bg-warning-soft text-warning rounded-full px-1.5 py-0.5">
                            Money
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label={`Add a to-do at the same time as ${column[0]!.title}`}
                  title="Add one that runs at the same time"
                  onClick={() => onParallel(column[0]!)}
                  style={
                    narrow
                      ? undefined
                      : {
                          gridColumn: c + 1,
                          gridRow: Math.max(...column.map((i) => lanes.get(i.key)!)) + 2,
                        }
                  }
                  className="text-muted-foreground hover:border-primary hover:text-primary flex justify-center rounded-lg border border-dashed py-1 opacity-40 transition hover:opacity-100 focus-visible:opacity-100"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>

      {!narrow &&
        lines.map((l) => (
          <button
            key={`${l.from}-${l.to}`}
            type="button"
            aria-label={`Insert a to-do between ${items.find((i) => i.key === l.from)?.title} and ${items.find((i) => i.key === l.to)?.title}`}
            title="Insert a step here"
            onClick={() => onInsert(l)}
            style={{ left: l.plus.x, top: l.plus.y }}
            className="bg-card text-primary border-primary absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border opacity-0 transition hover:scale-125 hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-60"
          >
            <Plus className="size-3" />
          </button>
        ))}
    </div>
  );
}
