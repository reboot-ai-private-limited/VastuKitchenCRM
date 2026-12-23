import type { ReactNode } from 'react';

/** Add and Edit lead: a wide modal, fixed header and buttons, two columns that scroll. */
export const LEAD_DIALOG = 'flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl';
export const LEAD_DIALOG_BODY = 'min-h-0 flex-1 space-y-5 overflow-y-auto p-4';
export const LEAD_DIALOG_FOOTER = 'm-0';

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
        {title}
      </h3>
      <div className="grid items-start gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}
