import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A bordered, flat panel: the prototype's `.panel`. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('bg-card overflow-hidden rounded-[10px] border', className)}>{children}</section>;
}

/** Full-width row with a bold title, a muted line under it and a chevron: Masters, Documents, Reports. */
export function ListRow({
  title,
  sub,
  href,
  onClick,
  lead,
}: {
  title: string;
  sub?: string;
  href?: string;
  onClick?: () => void;
  /** A short green id, e.g. `1.1`. */
  lead?: string;
}) {
  const cls =
    'hover:bg-accent/60 flex w-full items-center gap-3 border-b px-5 py-4 text-left transition-colors last:border-0';
  const body = (
    <>
      {lead && <span className="text-primary min-w-8 text-[11px] font-semibold">{lead}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        {sub && <span className="text-muted-foreground mt-0.5 block text-[13px]">{sub}</span>}
      </span>
      <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

/** Small green status pill. */
export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-block rounded-full bg-[#e8f4ee] px-2 py-0.5 text-[11px] text-[#08755c]', className)}>
      {children}
    </span>
  );
}

/** Grey hint box under a form section. */
export function NoteBox({ children }: { children: ReactNode }) {
  return <p className="my-3.5 rounded-[7px] border border-[#e0ebe5] bg-[#f3f7f5] px-3.5 py-3 text-xs text-[#52675d]">{children}</p>;
}

/** Search and filters above a table. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="mb-3.5 flex flex-wrap gap-2">{children}</div>;
}
