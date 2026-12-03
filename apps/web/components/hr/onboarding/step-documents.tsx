'use client';

import { FileText, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  HR_DOCUMENT_FORMATS,
  HR_DOCUMENT_MAX_MB,
  HR_DOCUMENT_TYPES,
  type HrDocumentType,
} from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useDocuments, useRemoveDocument, useUploadDocument } from '@/lib/api/hr-onboarding';
import { formatDate } from '@/lib/format';
import { DOCUMENT_LABEL, fileFormat } from '@/lib/hr-onboarding';
import { Field, type StepProps } from './field';

const ACCEPT = HR_DOCUMENT_FORMATS.map((f) => `.${f}`).join(',');

/** Step 2: ID proofs, address proof, offer letter. Optional: skip and add later from their record. */
export function StepDocuments({ userId, next, back }: StepProps) {
  const docs = useDocuments(userId);
  const upload = useUploadDocument(userId);
  const remove = useRemoveDocument(userId);
  const [type, setType] = useState<HrDocumentType>('ID_PROOF');
  const [label, setLabel] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!(HR_DOCUMENT_FORMATS as readonly string[]).includes(fileFormat(file.name)))
      return setError('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).');
    if (file.size > HR_DOCUMENT_MAX_MB * 1024 * 1024)
      return setError(`Files can be at most ${HR_DOCUMENT_MAX_MB} MB.`);
    setProgress(0);
    upload.mutate(
      { file, type, label, onProgress: setProgress },
      {
        onSuccess: () => {
          toast.success('Document saved');
          setLabel('');
        },
        onError: (e) =>
          setError(
            e instanceof ApiError || e instanceof Error
              ? e.message
              : 'The file could not be uploaded.',
          ),
        onSettled: () => {
          setProgress(null);
          if (input.current) input.current.value = '';
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Add a document</h2>
        <div className="grid gap-4 sm:grid-cols-[16rem_1fr_auto] sm:items-end">
          <Field id="doc-type" label="What is it?">
            <Select value={type} onValueChange={(v) => setType(v as HrDocumentType)}>
              <SelectTrigger id="doc-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HR_DOCUMENT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {DOCUMENT_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            id="doc-label"
            label="Name (optional)"
            hint="e.g. Aadhaar front. The file name is used if empty."
          >
            <Input
              id="doc-label"
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <div>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              id="doc-file"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <Button
              type="button"
              onClick={() => input.current?.click()}
              disabled={upload.isPending}
            >
              <Upload />{' '}
              {progress === null ? 'Choose file' : `Uploading ${Math.round(progress * 100)}%`}
            </Button>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">
          PDF or photo, up to {HR_DOCUMENT_MAX_MB} MB each.
        </p>
        {error && (
          <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
            {error}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Saved ({docs.data?.length ?? 0})</h2>
        {docs.data && docs.data.length === 0 && (
          <p className="text-muted-foreground text-sm">
            Nothing yet. You can skip this and add documents later.
          </p>
        )}
        <ul className="divide-y rounded-lg border text-sm">
          {(docs.data ?? []).map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2">
              <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <a
                  href={d.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium hover:underline"
                >
                  {d.label}
                </a>
                <p className="text-muted-foreground text-xs">
                  {DOCUMENT_LABEL[d.type]} · {formatDate(d.uploadedAt)}
                  {d.uploadedByName && ` · by ${d.uploadedByName}`}
                </p>
              </div>
              <ConfirmButton
                title={`Remove “${d.label}”?`}
                description="The file is deleted."
                onConfirm={() => remove.mutate(d.id, { onSuccess: () => toast.success('Removed') })}
              >
                <Button variant="ghost" size="icon" aria-label={`Remove ${d.label}`}>
                  <Trash2 />
                </Button>
              </ConfirmButton>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex justify-between">
        <Button variant="ghost" onClick={back}>
          Back
        </Button>
        <Button onClick={next}>{docs.data?.length ? 'Continue' : 'Skip for now'}</Button>
      </div>
    </div>
  );
}
