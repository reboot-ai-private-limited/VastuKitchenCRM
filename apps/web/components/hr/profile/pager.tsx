'use client';

import { Button } from '@/components/ui/button';

export const PAGE = 12;

/** Previous / Next under a list that is paged in the browser. */
export function Pager({ page, total, size = PAGE, onPage }: { page: number; total: number; size?: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-2">
      <p className="text-muted-foreground tabular text-xs">
        {(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
