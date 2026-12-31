import type { ProjectDto } from '@vastu/contracts';
import Link from 'next/link';
import { useProjectTodos } from '@/lib/api/todos';
import { formatDate } from '@/lib/format';

export function SalesBrief({ project, task = false }: { project: ProjectDto; task?: boolean }) {
  const b = project.salesBrief;
  if (!b && !(task && project.siteAddress)) return null;
  return (
    <details
      open={!task}
      className="min-w-0 space-y-2 border-y py-3 text-sm [overflow-wrap:anywhere]"
    >
      <summary className="cursor-pointer font-medium">
        Sales brief{' '}
        {b?.deliveryDate && (
          <span className="text-muted-foreground text-xs">
            {' '}
            · Target {formatDate(b.deliveryDate)}
          </span>
        )}
      </summary>
      {task && (
        <p>
          {project.customer.name} · {project.customer.phone}
        </p>
      )}
      {task && project.siteAddress && <p>{project.siteAddress}</p>}
      {b?.requirements && (
        <div>
          <h4 className="text-muted-foreground text-xs">Customer requirements</h4>
          <p className="whitespace-pre-wrap">{b.requirements}</p>
        </div>
      )}
      {b?.commitments && (
        <div>
          <h4 className="text-muted-foreground text-xs">Sales commitments</h4>
          <p className="whitespace-pre-wrap">{b.commitments}</p>
        </div>
      )}
    </details>
  );
}

export function EarlierWork({ projectId, ids }: { projectId: string; ids: string[] }) {
  const { data } = useProjectTodos(projectId, false);
  const done = data?.filter((t) => ids.includes(t.id) && t.completed && !t.system?.skippedReason);
  if (!done?.length) return null;
  return (
    <section className="space-y-2 text-sm [overflow-wrap:anywhere]">
      <h3 className="font-medium">Previous work</h3>
      {done.map((t) => {
        const final = t.measurements?.find((m) => m.final);
        const files = [
          ...t.files,
          ...(final?.files ?? []),
          ...t.images.map((i, n) => ({ ...i, fileName: 'Photo ' + (n + 1) })),
        ];
        return (
          <div key={t.id}>
            <Link
              className="text-primary underline"
              href={`/projects/${projectId}?tab=todos&todo=${t.id}`}
            >
              {t.title}
            </Link>
            {final && (
              <p>
                Final measurement · {final.title} {final.note}
              </p>
            )}
            {files.map((f, i) => (
              <a
                key={i}
                className="block text-primary text-xs underline py-1"
                href={f.url}
                target="_blank"
                rel="noreferrer"
              >
                {f.fileName}
              </a>
            ))}
          </div>
        );
      })}
    </section>
  );
}
