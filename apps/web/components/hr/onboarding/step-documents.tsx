'use client';

import {
  HR_DOCUMENT_FORMATS,
  HR_DOCUMENT_MAX_MB,
  type EmployeeDocumentDto,
  type HrDocTypeDto,
} from '@vastu/contracts';
import { Check, FileText, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import {
  useDocTypes,
  useDocuments,
  useRemoveDocument,
  useSetDocumentNumber,
  useUploadDocument,
} from '@/lib/api/hr-onboarding';
import { formatDate } from '@/lib/format';
import { documentFor, imageStatus, limitsText } from '@/lib/hr-documents';
import { fileFormat } from '@/lib/hr-onboarding';
import { cn } from '@/lib/utils';
import type { StepProps } from './field';
import { StepFooter } from './step-kit';

const ACCEPT = HR_DOCUMENT_FORMATS.map((f) => `.${f}`).join(',');
const message = (e: unknown) =>
  e instanceof ApiError || e instanceof Error
    ? e.message
    : 'Something went wrong. Please try again.';

/**
 * Step 2: one row for each kind of document in the master list, with its images and number.
 * "Other" is for anything else, named by hand. Skip it now and add documents later.
 */
export function StepDocuments({ userId, next, back }: StepProps) {
  const docs = useDocuments(userId);
  const list = docs.data ?? [];
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <DocumentsEditor userId={userId} />
      <StepFooter busy={false} back={back} continueLabel={list.length ? 'Save & continue' : 'Skip for now'} />
    </form>
  );
}

/** Every kind of document in the master list for one person: upload, replace, remove, number. Used in onboarding and on the profile. */
export function DocumentsEditor({ userId }: { userId: string }) {
  const types = useDocTypes();
  const docs = useDocuments(userId);
  const [others, setOthers] = useState<string[]>([]);
  const list = docs.data ?? [];
  const active = (types.data ?? []).filter((t) => t.active);
  const regular = active
    .filter((t) => !t.custom)
    .sort((a, b) => Number(b.required) - Number(a.required) || a.order - b.order);
  const other = active.find((t) => t.custom);
  // "Other" documents already saved, plus any name just started.
  const otherNames = [
    ...new Set([
      ...list.filter((d) => d.typeId === other?.id).map((d) => d.customName ?? ''),
      ...others,
    ]),
  ].filter(Boolean);
  const lacking = regular.filter(
    (t) => t.required && imageStatus(t, documentFor(list, t.id)).state !== 'done',
  ).length;

  return (
    <div className="space-y-3">
      {types.isPending || docs.isPending ? (
        <div className="space-y-2" aria-hidden>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          <li className="text-muted-foreground flex gap-3 bg-[#f3f6f4] px-3 py-2 text-xs font-medium">
            <span className="w-5" aria-hidden />
            <span className="flex-1">Document · requirement · status</span>
            <span>Action</span>
          </li>
          {regular.map((t) => (
            <DocRow key={t.id} userId={userId} type={t} doc={documentFor(list, t.id)} />
          ))}
          {other &&
            otherNames.map((name) => (
              <DocRow
                key={name}
                userId={userId}
                type={other}
                doc={documentFor(list, other.id, name)}
                name={name}
              />
            ))}
        </ul>
      )}
      {other && <AddOther onAdd={(n) => setOthers((o) => [...o, n])} taken={otherNames} />}
      <p className="text-muted-foreground text-xs">
        PDF or photo, up to {HR_DOCUMENT_MAX_MB} MB each.{' '}
        {lacking > 0 &&
          `${lacking} required document${lacking === 1 ? ' is' : 's are'} still needed.`}
      </p>
    </div>
  );
}

function AddOther({ onAdd, taken }: { onAdd: (name: string) => void; taken: string[] }) {
  const [name, setName] = useState('');
  const n = name.trim();
  const clash = taken.some((t) => t.toLowerCase() === n.toLowerCase());
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!n || clash) return;
        onAdd(n);
        setName('');
      }}
    >
      <Input
        aria-label="Name of another document"
        placeholder="Another document, e.g. Driving licence"
        maxLength={80}
        className="max-w-xs"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" variant="outline" size="sm" disabled={!n || clash}>
        <Plus /> Add
      </Button>
    </form>
  );
}

function DocRow({
  userId,
  type,
  doc,
  name,
}: {
  userId: string;
  type: HrDocTypeDto;
  doc: EmployeeDocumentDto | undefined;
  name?: string;
}) {
  const upload = useUploadDocument(userId);
  const remove = useRemoveDocument(userId);
  const setNumber = useSetDocumentNumber(userId);
  const [number, setNum] = useState(doc?.number ?? '');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const st = imageStatus(type, doc);
  const title = name ?? type.name;

  function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!(HR_DOCUMENT_FORMATS as readonly string[]).includes(fileFormat(file.name)))
      return setError('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).');
    if (file.size > HR_DOCUMENT_MAX_MB * 1024 * 1024)
      return setError(`Files can be at most ${HR_DOCUMENT_MAX_MB} MB.`);
    setProgress(0);
    upload.mutate(
      {
        file,
        typeId: type.id,
        ...(name ? { customName: name } : {}),
        ...(type.hasNumber && number.trim() ? { number } : {}),
        onProgress: setProgress,
      },
      {
        onError: (e) => setError(message(e)),
        onSettled: () => {
          setProgress(null);
          if (input.current) input.current.value = '';
        },
      },
    );
  }

  function saveNumber() {
    if (!doc || number.trim() === (doc.number ?? '')) return;
    setError(null);
    setNumber.mutate(
      { typeId: type.id, ...(name ? { customName: name } : {}), number: number.trim() || null },
      { onSuccess: () => toast.success('Number saved'), onError: (e) => setError(message(e)) },
    );
  }

  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.6875rem]',
            st.state === 'done'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'text-muted-foreground',
          )}
          aria-hidden
        >
          {st.state === 'done' && <Check className="size-3" />}
        </span>
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{title}</span>{' '}
          <span className="text-muted-foreground text-xs">
            {type.required ? 'Required' : 'Optional'} · {limitsText(type)}
            {st.have > 0 || type.required ? ` · ${st.text}` : ''}
          </span>
        </p>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          aria-label={`Choose a file for ${title}`}
          onChange={(e) => pick(e.target.files?.[0])}
        />
        {st.canAdd && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
          >
            <Upload />{' '}
            {progress === null
              ? st.have === 0
                ? 'Add'
                : 'Add another'
              : `${Math.round(progress * 100)}%`}
          </Button>
        )}
      </div>
      {type.hasNumber && (
        <div className="flex items-center gap-2 pl-8">
          <Input
            aria-label={type.numberLabel ?? `${title} number`}
            placeholder={type.numberLabel ?? 'Number'}
            className="h-8 max-w-56"
            value={number}
            onChange={(e) => setNum(e.target.value.toUpperCase())}
            onBlur={saveNumber}
          />
          {!doc && (
            <span className="text-muted-foreground text-xs">Saved with the first image</span>
          )}
        </div>
      )}
      {doc && doc.files.length > 0 && (
        <ul className="space-y-1 pl-8 text-sm">
          {doc.files.map((f) => (
            <li key={f.id} className="flex items-center gap-2">
              <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate hover:underline"
              >
                {f.label}
              </a>
              <span className="text-muted-foreground hidden text-xs sm:inline">
                {formatDate(f.uploadedAt)}
                {f.uploadedByName && ` · ${f.uploadedByName}`}
              </span>
              <ConfirmButton
                title={`Remove “${f.label}”?`}
                description="The file is deleted."
                onConfirm={() => remove.mutate(f.id, { onSuccess: () => toast.success('Removed') })}
              >
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={`Remove ${f.label}`}
                >
                  <Trash2 />
                </Button>
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-danger pl-8 text-xs">
          {error}
        </p>
      )}
    </li>
  );
}
