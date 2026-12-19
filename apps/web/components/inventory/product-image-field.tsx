'use client';

import type { ImageDto, ImageInputDto } from '@vastu/contracts';
import { ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { discardProductUpload, fetchProductUploadTicket } from '@/lib/api/inventory';
import { imageProblem, uploadToTicket } from '@/lib/upload';

/** A single picture: pick a file, it goes straight to storage, and the field holds what to save. */
export function ProductImageField({
  label,
  current,
  value,
  onChange,
  size = 'md',
}: {
  label: string;
  /** The picture already saved (shown until a new one is picked). */
  current: ImageDto | null;
  value: ImageInputDto | null | undefined;
  /** `undefined` keeps what is saved, `null` removes it, an object replaces it. */
  onChange: (v: ImageInputDto | null | undefined) => void;
  size?: 'sm' | 'md';
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = value === null ? null : (preview ?? current?.thumbUrl ?? null);
  const box = size === 'sm' ? 'size-14' : 'size-24';

  async function pick(file: File | undefined) {
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) return setError(problem);
    setError(null);
    setProgress(0);
    try {
      const ticket = await fetchProductUploadTicket();
      const uploaded = await uploadToTicket(ticket, file, setProgress);
      // A picture uploaded here earlier and replaced now is not wanted any more.
      if (value) void discardProductUpload(value.publicId);
      setPreview(URL.createObjectURL(file));
      onChange(uploaded);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The picture could not be uploaded.');
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={label}
          onClick={() => input.current?.click()}
          className={`${box} bg-muted text-muted-foreground relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed`}
        >
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="" className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-5" aria-hidden />
          )}
          {progress !== null && (
            <span className="bg-background/80 absolute inset-0 flex items-center justify-center text-xs">
              {Math.round(progress * 100)}%
            </span>
          )}
        </button>
        {shown && (
          <button
            type="button"
            aria-label={`Remove ${label.toLowerCase()}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              // Uploaded in this form and not saved yet: delete it from storage too.
              if (value) void discardProductUpload(value.publicId);
              setPreview(null);
              onChange(value ? undefined : null);
            }}
          >
            <X className="size-4" />
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
