'use client';

import { X } from 'lucide-react';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * Where an editor shows. By default a centred dialog (for one-off actions); inside
 * `<InlineSurfaces>` the same editor is drawn in the page, as a card, with a Close button.
 * Both replace the side sheets the HR editors used to open.
 */
const InlineContext = createContext(false);

export function InlineSurfaces({ children }: { children: ReactNode }) {
  return <InlineContext.Provider value>{children}</InlineContext.Provider>;
}

const OnCloseContext = createContext<(() => void) | null>(null);

export function Surface({ open = true, onOpenChange, children }: { open?: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode }) {
  const inline = useContext(InlineContext);
  if (inline) return <OnCloseContext.Provider value={onOpenChange ? () => onOpenChange(false) : null}>{children}</OnCloseContext.Provider>;
  return (
    <Dialog open={open} {...(onOpenChange ? { onOpenChange } : {})}>
      {children}
    </Dialog>
  );
}

export function SurfaceContent({ children, className }: { children: ReactNode; className?: string }) {
  const inline = useContext(InlineContext);
  const close = useContext(OnCloseContext);
  if (inline)
    return (
      <section className="bg-card relative space-y-4 rounded-[10px] border p-[18px]">
        {close && (
          <Button type="button" variant="ghost" size="icon-sm" className="absolute top-2 right-2" onClick={close} aria-label="Close">
            <X />
          </Button>
        )}
        {children}
      </section>
    );
  return <DialogContent className={cn('max-h-[90vh] gap-4 overflow-y-auto sm:max-w-2xl', className?.includes('max-w-xl') ? 'sm:max-w-xl' : '')}>{children}</DialogContent>;
}

export function SurfaceHeader({ children }: { children: ReactNode }) {
  return useContext(InlineContext) ? <div className="space-y-1">{children}</div> : <DialogHeader>{children}</DialogHeader>;
}

export function SurfaceTitle(props: ComponentProps<'h2'>) {
  return useContext(InlineContext) ? <h2 className="text-base font-semibold" {...props} /> : <DialogTitle {...props} />;
}

export function SurfaceDescription(props: ComponentProps<'p'>) {
  return useContext(InlineContext) ? <p className="text-muted-foreground text-sm" {...props} /> : <DialogDescription {...props} />;
}

export function SurfaceFooter({ children, className }: { children: ReactNode; className?: string }) {
  return useContext(InlineContext) ? <div className={cn('flex flex-wrap justify-end gap-2 border-t pt-4', className)}>{children}</div> : <DialogFooter className={className}>{children}</DialogFooter>;
}
