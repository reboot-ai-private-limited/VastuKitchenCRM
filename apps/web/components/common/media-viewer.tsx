'use client';

import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ConfirmButton } from './confirm-button';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface ViewerItem {
  kind: 'IMAGE' | 'VIDEO' | 'PDF' | 'FILE';
  /** The original (opened in a new tab for PDFs and other files). */
  url: string;
  /** What the viewer shows: the photo, or a PDF's first page. */
  previewUrl?: string | null;
  downloadUrl: string;
  fileName?: string | null;
}

const MAX = 5;

/**
 * Full-screen viewer for photos, videos and PDF first pages: arrows / ←→ keys to move, mouse wheel,
 * double-click or the +/− buttons to zoom, drag to pan when zoomed, and a Download button.
 */
export function MediaViewer({
  items,
  index,
  onIndex,
  onClose,
  onRemove,
}: {
  items: ViewerItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** Removes the item being shown (asks first). Absent when the viewer may not. */
  onRemove?: () => void;
}) {
  const item = items[index];
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const many = items.length > 1;

  if (!item) return null;
  // A new item starts unzoomed.
  const go = (d: number) => {
    setScale(1);
    setPos({ x: 0, y: 0 });
    onIndex((index + d + items.length) % items.length);
  };
  const zoom = (next: number) => {
    const s = Math.min(MAX, Math.max(1, next));
    setScale(s);
    if (s === 1) setPos({ x: 0, y: 0 });
  };
  const zoomable = item.kind === 'IMAGE' || item.kind === 'PDF';
  const src = item.previewUrl ?? item.url;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex h-[92dvh] max-w-[96vw] flex-col gap-2 p-2 sm:max-w-[96vw]"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' && many) go(-1);
          if (e.key === 'ArrowRight' && many) go(1);
          if (e.key === '+' || e.key === '=') zoom(scale * 1.5);
          if (e.key === '-') zoom(scale / 1.5);
        }}
      >
        <div className="flex items-center gap-2 pr-10">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">
            {item.fileName ?? 'Preview'}
            {many && (
              <span className="text-muted-foreground ml-2 font-normal">
                {index + 1} / {items.length}
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Use the arrow keys to move between files and plus or minus to zoom.
          </DialogDescription>
          {zoomable && (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Zoom out"
                onClick={() => zoom(scale / 1.5)}
              >
                <Minus />
              </Button>
              <span className="tabular w-10 text-center text-xs">{Math.round(scale * 100)}%</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Zoom in"
                onClick={() => zoom(scale * 1.5)}
              >
                <Plus />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Reset zoom"
                onClick={() => zoom(1)}
              >
                <RotateCcw />
              </Button>
            </>
          )}
          {item.kind === 'PDF' && (
            <Button size="sm" variant="outline" asChild>
              <a href={item.url} target="_blank" rel="noreferrer">
                <ExternalLink /> Open PDF
              </a>
            </Button>
          )}
          <Button size="sm" variant="outline" asChild>
            <a href={item.downloadUrl} target="_blank" rel="noreferrer" download>
              <Download /> Download
            </a>
          </Button>
          {onRemove && (
            <ConfirmButton
              title={`Remove ${item.fileName ?? 'this file'}?`}
              description="It is deleted for everyone and cannot be brought back."
              onConfirm={onRemove}
            >
              <Button size="sm" variant="destructive">
                <Trash2 /> Remove
              </Button>
            </ConfirmButton>
          )}
        </div>

        <div
          className="bg-muted/40 relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md"
          onWheel={(e) => zoomable && zoom(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2))}
        >
          {zoomable ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={item.fileName ?? 'Preview'}
              draggable={false}
              onDoubleClick={() => zoom(scale > 1 ? 1 : 2.5)}
              onPointerDown={(e) => {
                if (scale === 1) return;
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
                setDragging(true);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                setPos({
                  x: d.px + (e.clientX - d.x) / scale,
                  y: d.py + (e.clientY - d.y) / scale,
                });
              }}
              onPointerUp={() => {
                drag.current = null;
                setDragging(false);
              }}
              className="max-h-full max-w-full object-contain select-none"
              style={{
                transform: `scale(${scale}) translate(${pos.x}px, ${pos.y}px)`,
                cursor: scale > 1 ? 'grab' : 'zoom-in',
                transition: dragging ? 'none' : 'transform 120ms ease-out',
              }}
            />
          ) : item.kind === 'VIDEO' ? (
            <video src={item.url} controls autoPlay className="max-h-full max-w-full" />
          ) : (
            <div className="text-muted-foreground space-y-3 text-center text-sm">
              <p>No preview for this kind of file.</p>
              <Button asChild>
                <a href={item.downloadUrl} target="_blank" rel="noreferrer" download>
                  <Download /> Download {item.fileName ?? 'file'}
                </a>
              </Button>
            </div>
          )}
          {many && (
            <>
              <Button
                size="icon"
                variant="secondary"
                aria-label="Previous"
                className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full"
                onClick={() => go(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon"
                variant="secondary"
                aria-label="Next"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full"
                onClick={() => go(1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
        {item.kind === 'PDF' && (
          <p className="text-muted-foreground text-center text-xs">
            Showing the first page. “Open PDF” shows all of it.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
