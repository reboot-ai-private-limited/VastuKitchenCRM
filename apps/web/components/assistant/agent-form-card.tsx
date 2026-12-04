'use client';

import {
  addCustomerBodySchema,
  createDraftBodySchema,
  createLeadBodySchema,
  createProjectBodySchema,
  createStockItemBodySchema,
  raiseComplaintBodySchema,
  todoDueSchema,
  type AssistantFormKind,
  type AssistantFormRequestDto,
} from '@vastu/contracts';
import { ArrowUpRight, CheckCircle2, ClipboardList, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { useCancelAssistantForm, useSubmitAssistantForm } from '@/lib/api/assistant';
import { ApiError } from '@/lib/api/client';
import { citationHref } from '@/lib/assistant-stream';
import {
  AgentFormFields,
  buildInitialFormDraft,
  type AgentFormDraft,
} from './agent-form-fields';

const SUBMIT_LABEL: Record<AssistantFormKind, string> = {
  CREATE_LEAD: 'Add lead',
  CREATE_PROJECT: 'Create project',
  RAISE_COMPLAINT: 'Raise complaint',
  CREATE_TODO: 'Add to-do',
  CREATE_CUSTOMER: 'Add customer',
  CREATE_STOCK_ITEM: 'Add stock item',
  CREATE_STAFF_DRAFT: 'Create draft',
};

const clientTodoSchema = z.object({
  projectId: z.string().trim().min(1, 'Choose a project.'),
  title: z.string().trim().min(1, 'Enter a title.').max(200),
  notes: z.string().trim().min(1).max(5000).optional(),
  dueOn: todoDueSchema.optional(),
  listName: z.string().trim().min(1).max(120).optional(),
  assigneeIds: z.array(z.string().min(1)).optional(),
});

function validateAndBuildPayload(
  kind: AssistantFormKind,
  draft: AgentFormDraft,
): { ok: true; values: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const mapZod = (res: z.SafeParseReturnType<unknown, unknown>) => {
    if (res.success) {
      return { ok: true as const, values: res.data as Record<string, unknown> };
    }
    const errors: Record<string, string> = {};
    for (const issue of res.error.issues) {
      const k = String(issue.path[0] ?? 'form');
      errors[k] ||= issue.message;
    }
    return { ok: false as const, errors };
  };

  switch (kind) {
    case 'CREATE_LEAD': {
      const raw: Record<string, unknown> = {
        name: draft.name,
        phone: draft.phone,
        source: draft.source,
      };
      if (draft.altPhone.trim()) raw['altPhone'] = draft.altPhone;
      if (draft.email.trim()) raw['email'] = draft.email;
      if (draft.city.trim()) raw['city'] = draft.city;
      if (draft.notes.trim()) raw['notes'] = draft.notes;
      if (draft.productsOfInterest.length > 0) raw['productsOfInterest'] = draft.productsOfInterest;
      const parsed = createLeadBodySchema.safeParse(raw);
      if (!parsed.success) {
        const errors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const f = String(issue.path[0] ?? 'form');
          errors[f] ||=
            f === 'name'
              ? 'Enter a name.'
              : f === 'source'
                ? 'Choose a source.'
                : f === 'email'
                  ? 'Enter a valid email address.'
                  : issue.message;
        }
        return { ok: false, errors };
      }
      return { ok: true, values: parsed.data as unknown as Record<string, unknown> };
    }
    case 'CREATE_PROJECT': {
      const raw: Record<string, unknown> = { name: draft.name };
      if (draft.projectMode === 'lead' && draft.leadId) raw['leadId'] = draft.leadId;
      if (draft.projectMode === 'customer' && draft.customerId) raw['customerId'] = draft.customerId;
      if (draft.siteAddress.trim()) raw['siteAddress'] = draft.siteAddress;
      if (draft.value.trim()) {
        const num = Number(draft.value.replace(/,/g, ''));
        if (!Number.isInteger(num) || num < 0) {
          return { ok: false, errors: { value: 'Enter whole rupees.' } };
        }
        raw['value'] = num;
      }
      if (!raw['leadId'] && !raw['customerId']) {
        return {
          ok: false,
          errors: {
            [draft.projectMode === 'lead' ? 'leadId' : 'customerId']:
              draft.projectMode === 'lead' ? 'Pick a lead.' : 'Pick a customer.',
          },
        };
      }
      return mapZod(createProjectBodySchema.safeParse(raw));
    }
    case 'RAISE_COMPLAINT':
      return mapZod(
        raiseComplaintBodySchema.safeParse({
          projectId: draft.projectId,
          description: draft.description,
        }),
      );
    case 'CREATE_TODO':
      return mapZod(
        clientTodoSchema.safeParse({
          projectId: draft.projectId,
          title: draft.title,
          ...(draft.notes.trim() ? { notes: draft.notes } : {}),
          ...(draft.dueOn.trim() ? { dueOn: draft.dueOn } : {}),
          ...(draft.listName.trim() ? { listName: draft.listName } : {}),
          ...(draft.assigneeIds.length ? { assigneeIds: draft.assigneeIds } : {}),
        }),
      );
    case 'CREATE_CUSTOMER':
      return mapZod(
        addCustomerBodySchema.safeParse({
          name: draft.name,
          phone: draft.phone,
          ...(draft.city.trim() ? { city: draft.city } : {}),
        }),
      );
    case 'CREATE_STOCK_ITEM': {
      const opening = draft.openingQuantity.trim() === '' ? 0 : Number(draft.openingQuantity);
      const min = draft.minLevel.trim() === '' ? 0 : Number(draft.minLevel);
      return mapZod(
        createStockItemBodySchema.safeParse({
          name: draft.name,
          unit: draft.unit,
          ...(draft.category.trim() ? { category: draft.category } : {}),
          openingQuantity: opening,
          minLevel: min,
        }),
      );
    }
    case 'CREATE_STAFF_DRAFT':
      return mapZod(createDraftBodySchema.safeParse({ name: draft.name, phone: draft.phone }));
  }
}

/** Compact row shown inside the message bubble (opens the pop-up when OPEN, links to record when SUBMITTED). */
export function AgentFormMessagePill({
  form,
  onOpen,
}: {
  form: AssistantFormRequestDto;
  onOpen?: (formId: string) => void;
}) {
  if (form.status === 'SUBMITTED') {
    return (
      <div className="bg-card flex items-center justify-between gap-3 rounded-xl border p-3 text-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <CheckCircle2 className="text-success size-4 shrink-0" aria-hidden />
          <p className="truncate font-medium">
            {form.submittedSummary ?? `${form.title} submitted`}
          </p>
        </div>
        {form.submittedRef && (
          <Link
            href={citationHref(form.submittedRef)}
            className="bg-secondary hover:bg-primary-soft text-foreground inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
          >
            <span>Open</span>
            <ArrowUpRight className="size-3" aria-hidden />
          </Link>
        )}
      </div>
    );
  }

  if (form.status === 'CANCELLED') {
    return (
      <div className="text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs">
        <X className="size-3.5 shrink-0" aria-hidden />
        <span>{form.title} form dismissed</span>
      </div>
    );
  }

  return (
    <div className="bg-primary-soft/40 flex items-center justify-between gap-3 rounded-xl border p-3 text-sm">
      <div className="flex min-w-0 items-center gap-2.5">
        <ClipboardList className="text-primary size-4 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="truncate font-medium">{form.title}</p>
          <p className="text-muted-foreground truncate text-xs">Ready to fill & submit</p>
        </div>
      </div>
      {onOpen && (
        <Button type="button" size="sm" onClick={() => onOpen(form.id)}>
          Open form
        </Button>
      )}
    </div>
  );
}

/** Pop-up form overlay anchored directly inside the chat UI pane. */
export function AgentFormPopup({
  form,
  messageId,
  conversationId,
  onMinimize,
  onCompleted,
}: {
  form: AssistantFormRequestDto;
  messageId: string | null;
  conversationId: string;
  onMinimize: () => void;
  onCompleted: () => void;
}) {
  const [draft, setDraft] = useState<AgentFormDraft>(() => buildInitialFormDraft(form));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [duplicateLeadId, setDuplicateLeadId] = useState<string | null>(null);

  const submitMut = useSubmitAssistantForm();
  const cancelMut = useCancelAssistantForm();
  const busy = submitMut.isPending || cancelMut.isPending || !messageId;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onMinimize();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onMinimize]);

  const setField = <K extends keyof AgentFormDraft>(key: K, val: AgentFormDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageId) return;
    setBanner(null);
    setDuplicateLeadId(null);

    const checked = validateAndBuildPayload(form.kind, draft);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});

    submitMut.mutate(
      {
        messageId,
        formId: form.id,
        kind: form.kind,
        conversationId,
        values: checked.values,
      },
      {
        onSuccess: ({ res }) => {
          toast.success(res.form.submittedSummary ?? `${form.title} saved`);
          onCompleted();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409 && form.kind === 'CREATE_LEAD') {
            setErrors({ phone: 'A lead with this phone number already exists.' });
            const existing = (err.details as { existingLeadId?: string } | undefined)
              ?.existingLeadId;
            if (existing) setDuplicateLeadId(existing);
            return;
          }
          if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
            setErrors(err.fieldErrors);
            return;
          }
          setBanner(
            err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
          );
        },
      },
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${form.id}-dialog-title`}
      className="bg-background/60 absolute inset-0 z-20 flex items-center justify-center p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onMinimize();
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="bg-card animate-in fade-in zoom-in-95 slide-in-from-bottom-2 flex max-h-[88%] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-xl duration-200"
      >
        <div className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
          <div className="space-y-0.5">
            <h2 id={`${form.id}-dialog-title`} className="text-base font-semibold">
              {form.title}
            </h2>
            {form.description && (
              <p className="text-muted-foreground text-xs">{form.description}</p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label="Minimize form to chat"
            title="Minimize to chat"
            onClick={onMinimize}
          >
            <Minus className="size-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {!messageId && (
            <p className="text-muted-foreground text-xs">Preparing form…</p>
          )}
          {banner && (
            <p role="alert" className="bg-danger-soft text-danger rounded-md px-3 py-2 text-xs">
              {banner}
            </p>
          )}
          <AgentFormFields
            form={form}
            draft={draft}
            setField={setField}
            errors={errors}
            duplicateLeadId={duplicateLeadId}
            disabled={busy}
          />
        </div>

        <div className="bg-card flex items-center justify-end gap-2 border-t px-5 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              if (!messageId) return;
              cancelMut.mutate(
                { messageId, formId: form.id, conversationId },
                { onSuccess: () => onCompleted() },
              );
            }}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {submitMut.isPending ? 'Saving…' : SUBMIT_LABEL[form.kind]}
          </Button>
        </div>
      </form>
    </div>
  );
}
