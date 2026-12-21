'use client';

import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { DayPicker, type DateRange } from 'react-day-picker';
import 'react-day-picker/style.css';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { addDays, businessDate, formatDay } from '@/lib/format';

/** A day, or the days from `from` to `to`, both included. One day: `from === to`. `YYYY-MM-DD`. */
export interface DayRange {
  from: string;
  to: string;
}

const toDate = (ymd: string): Date => {
  const [y = 0, m = 1, d = 1] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const toYmd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const describeRange = (r: DayRange): string =>
  r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} – ${formatDay(r.to)}`;

/**
 * One calendar for "a day, or from … to …". Click a day for just that day; click a second day to
 * make it a range. Shortcuts for today, yesterday, the last 7 days and this month.
 */
export function DateRangePicker({
  value,
  onChange,
  maxDays = 366,
  placeholder = 'Any date',
}: {
  /** `null`: no dates chosen yet. */
  value: DayRange | null;
  onChange: (r: DayRange) => void;
  maxDays?: number;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  // After the first click of a pair, the next click closes the range.
  const [picking, setPicking] = useState(false);
  const today = businessDate();
  const choose = (r: DayRange) => {
    onChange(r);
    setPicking(false);
    setOpen(false);
  };
  const shortcuts: Array<{ label: string; range: DayRange }> = [
    { label: 'Today', range: { from: today, to: today } },
    { label: 'Yesterday', range: { from: addDays(today, -1), to: addDays(today, -1) } },
    { label: 'Last 7 days', range: { from: addDays(today, -6), to: today } },
    { label: 'This month', range: { from: `${today.slice(0, 7)}-01`, to: today } },
  ];

  function click(day: Date) {
    const ymd = toYmd(day);
    if (!picking || !value) {
      onChange({ from: ymd, to: ymd });
      setPicking(true);
      return;
    }
    const [from, to] = ymd < value.from ? [ymd, value.from] : [value.from, ymd];
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > maxDays) {
      onChange({ from: ymd, to: ymd }); // too long: start over from this day
      return;
    }
    choose({ from, to });
  }

  const selected: DateRange | undefined = value ? { from: toDate(value.from), to: toDate(value.to) } : undefined;
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setPicking(false);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Dates" className="min-w-44 justify-start gap-2">
          <CalendarDays className="size-4" aria-hidden />
          {value ? describeRange(value) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3">
        <div className="mb-2 flex flex-wrap gap-1">
          {shortcuts.map((s) => (
            <Button key={s.label} size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => choose(s.range)}>
              {s.label}
            </Button>
          ))}
        </div>
        <DayPicker
          mode="range"
          selected={selected}
          onDayClick={click}
          defaultMonth={toDate(value?.to ?? today)}
          disabled={{ after: toDate(today) }}
          weekStartsOn={1}
          style={{ ['--rdp-accent-color' as string]: 'var(--primary)', ['--rdp-accent-background-color' as string]: 'var(--primary-soft)' }}
        />
        <p className="text-muted-foreground mt-1 text-xs">
          {picking ? 'Now click the last day, or the same day again.' : 'Click a day, then another to pick a range.'}
        </p>
      </PopoverContent>
    </Popover>
  );
}
