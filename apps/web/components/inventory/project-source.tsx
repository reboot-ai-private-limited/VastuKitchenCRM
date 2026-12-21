import type { OrderSource } from '@vastu/contracts';
import { FolderKanban } from 'lucide-react';
import Link from 'next/link';

export const SOURCE_OPTIONS = [
  { value: 'BOQ', label: 'From a project' },
  { value: 'MANUAL', label: 'Made by hand' },
] as const satisfies readonly { value: OrderSource; label: string }[];

/** The list's flag: a BOQ made this order, or someone tied it to a project. */
export function ProjectCell({ source, projectId, projectName }: { source: OrderSource; projectId: string | null; projectName: string | null }) {
  if (!projectId && source !== 'BOQ') return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {source === 'BOQ' && (
        <span className="bg-primary-soft text-primary inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
          <FolderKanban className="size-3" aria-hidden /> Project
        </span>
      )}
      {projectId && (
        <Link href={`/projects/${projectId}`} className="hover:underline">
          {projectName ?? 'Open project'}
        </Link>
      )}
    </span>
  );
}

/** The detail page's line for an order a BOQ made. */
export function FromProject({ projectId, projectName, customerName }: { projectId: string | null; projectName: string | null; customerName: string | null }) {
  return (
    <p className="text-muted-foreground text-sm">
      Created from project{' '}
      {projectId ? (
        <Link href={`/projects/${projectId}`} className="text-primary underline-offset-2 hover:underline">
          {projectName ?? 'Open project'}
        </Link>
      ) : null}{' '}
      (BOQ){customerName ? ` · ${customerName}` : ''}
    </p>
  );
}
