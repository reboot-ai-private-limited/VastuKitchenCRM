import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import {
  addCustomerBodySchema,
  createDraftBodySchema,
  createLeadBodySchema,
  createProjectBodySchema,
  createStockItemBodySchema,
  raiseComplaintBodySchema,
  todoDueSchema,
  type AssistantCitationDto,
  type AssistantFormKind,
  type AssistantFormRequestDto,
  type AssistantFormSubmitResultDto,
} from '@vastu/contracts';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { ApiError, request } from '@/lib/api/client';
import {
  buildMobileFormDraft,
  MobileAgentFormFields,
  type MobileAgentFormDraft,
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

const FORM_QUERY_KEYS: Record<AssistantFormKind, readonly string[]> = {
  CREATE_LEAD: ['leads'],
  CREATE_PROJECT: ['projects'],
  RAISE_COMPLAINT: ['complaints'],
  CREATE_TODO: ['todos'],
  CREATE_CUSTOMER: ['customers'],
  CREATE_STOCK_ITEM: ['stocks'],
  CREATE_STAFF_DRAFT: ['team'],
};

export function mobileCitationHref(c: AssistantCitationDto): Href | null {
  switch (c.kind) {
    case 'LEAD':
      return `/leads/${c.id}` as Href;
    case 'PROJECT':
    case 'OPS':
    case 'POST':
    case 'DOC':
      return `/projects/${c.id}` as Href;
    case 'COMPLAINT':
      return `/complaints/${c.id}` as Href;
    case 'TODO':
      return (c.subId ? `/todos/${c.subId}` : '/todos') as Href;
    case 'CUSTOMER':
      return `/customers/${c.id}` as Href;
    case 'PROPOSAL':
      return `/proposals/${c.id}` as Href;
    case 'EMPLOYEE':
      return '/team' as Href;
    case 'WHATSAPP':
    case 'STOCK':
      return null;
  }
}

const mobileTodoSchema = z.object({
  projectId: z.string().trim().min(1, 'Choose a project'),
  title: z.string().trim().min(1, 'Enter a title').max(200),
  notes: z.string().trim().min(1).max(5000).optional(),
  dueOn: todoDueSchema.optional(),
  assigneeIds: z.array(z.string().min(1)).optional(),
});

function validateMobileDraft(
  kind: AssistantFormKind,
  draft: MobileAgentFormDraft,
): { ok: true; values: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const mapZod = (res: z.SafeParseReturnType<unknown, unknown>) => {
    if (res.success) return { ok: true as const, values: res.data as Record<string, unknown> };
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
              ? 'Enter the customer name'
              : f === 'source'
                ? 'Choose a lead source'
                : f === 'email'
                  ? 'Enter a valid email address'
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
          return { ok: false, errors: { value: 'Enter whole rupees' } };
        }
        raw['value'] = num;
      }
      if (!raw['leadId'] && !raw['customerId']) {
        return {
          ok: false,
          errors: {
            [draft.projectMode === 'lead' ? 'leadId' : 'customerId']:
              draft.projectMode === 'lead' ? 'Pick a lead' : 'Pick a customer',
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
        mobileTodoSchema.safeParse({
          projectId: draft.projectId,
          title: draft.title,
          ...(draft.notes.trim() ? { notes: draft.notes } : {}),
          ...(draft.dueOn.trim() ? { dueOn: draft.dueOn } : {}),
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
    case 'CREATE_STOCK_ITEM':
      return mapZod(
        createStockItemBodySchema.safeParse({
          name: draft.name,
          unit: draft.unit,
          ...(draft.category.trim() ? { category: draft.category } : {}),
          openingQuantity: draft.openingQuantity.trim() === '' ? 0 : Number(draft.openingQuantity),
          minLevel: draft.minLevel.trim() === '' ? 0 : Number(draft.minLevel),
        }),
      );
    case 'CREATE_STAFF_DRAFT':
      return mapZod(createDraftBodySchema.safeParse({ name: draft.name, phone: draft.phone }));
  }
}

/** Compact pill inside the chat message bubble. */
export function MobileAgentFormMessagePill({
  form,
  onOpen,
  onNavigate,
}: {
  form: AssistantFormRequestDto;
  onOpen: (formId: string) => void;
  onNavigate?: () => void;
}) {
  const router = useRouter();

  if (form.status === 'SUBMITTED') {
    const href = form.submittedRef ? mobileCitationHref(form.submittedRef) : null;
    return (
      <View style={styles.submittedCard}>
        <Feather name="check-circle" size={16} color={colors.primary} />
        <Text style={styles.submittedText} numberOfLines={2}>
          {form.submittedSummary ?? `${form.title} saved`}
        </Text>
        {href ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onNavigate?.();
              router.push(href);
            }}
            style={styles.openPill}
          >
            <Text variant="caption" color={colors.primary}>
              Open
            </Text>
            <Feather name="arrow-up-right" size={13} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
    );
  }

  if (form.status === 'CANCELLED') {
    return (
      <View style={styles.cancelledRow}>
        <Feather name="x" size={14} color={colors.mutedForeground} />
        <Text variant="caption" muted>
          {form.title} form dismissed
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.openTriggerCard}>
      <Feather name="clipboard" size={16} color={colors.primary} />
      <View style={styles.submittedText}>
        <Text variant="label">{form.title}</Text>
        <Text variant="caption" muted>
          Ready to fill & submit
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen(form.id)}
        style={styles.fillButton}
      >
        <Text variant="caption" color={colors.primaryForeground}>
          Open form
        </Text>
      </Pressable>
    </View>
  );
}

/** Pop-up form card shown prominently inside the Vaastu Agent chat sheet. */
export function MobileAgentFormPopup({
  form,
  messageId,
  conversationId,
  onMinimize,
  onCompleted,
}: {
  form: AssistantFormRequestDto;
  messageId: string;
  conversationId: string;
  onMinimize: () => void;
  onCompleted: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<MobileAgentFormDraft>(() => buildMobileFormDraft(form));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);

  const setField = <K extends keyof MobileAgentFormDraft>(key: K, val: MobileAgentFormDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  const submitMut = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      request<AssistantFormSubmitResultDto>(
        'POST',
        `/assistant/messages/${encodeURIComponent(messageId)}/forms/${encodeURIComponent(form.id)}/submit`,
        { values },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', conversationId],
      });
      await queryClient.invalidateQueries({ queryKey: FORM_QUERY_KEYS[form.kind] });
      onCompleted();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409 && form.kind === 'CREATE_LEAD') {
        setErrors({ phone: 'A lead with this phone number already exists.' });
        return;
      }
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setErrors(err.fieldErrors);
        return;
      }
      setBanner(err instanceof Error ? err.message : 'Could not save. Please try again.');
    },
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      request<AssistantFormSubmitResultDto>(
        'POST',
        `/assistant/messages/${encodeURIComponent(messageId)}/forms/${encodeURIComponent(form.id)}/cancel`,
        {},
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', conversationId],
      });
      onCompleted();
    },
  });

  const busy = submitMut.isPending || cancelMut.isPending;

  const handleSubmit = () => {
    setBanner(null);
    const checked = validateMobileDraft(form.kind, draft);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    submitMut.mutate(checked.values);
  };

  return (
    <Animated.View
      entering={FadeInDown.springify().damping(18).stiffness(200)}
      style={styles.popupCard}
    >
      <View style={styles.popupTopBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to chat"
          onPress={onMinimize}
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={16} color={colors.primary} />
          <Text variant="caption" color={colors.primary}>
            Back to chat
          </Text>
        </Pressable>
      </View>

      <View style={styles.header}>
        <Text variant="section" color={colors.inkDeep}>
          {form.title}
        </Text>
        {form.description ? (
          <Text variant="caption" muted>
            {form.description}
          </Text>
        ) : null}
      </View>

      {banner ? (
        <Text variant="caption" color={colors.destructive}>
          {banner}
        </Text>
      ) : null}

      <MobileAgentFormFields form={form} draft={draft} setField={setField} errors={errors} />

      <View style={styles.actions}>
        <Button
          title="Cancel"
          variant="outline"
          size="md"
          disabled={busy}
          onPress={() => cancelMut.mutate()}
        />
        <Button
          title={SUBMIT_LABEL[form.kind]}
          size="md"
          loading={submitMut.isPending}
          disabled={busy}
          onPress={handleSubmit}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  popupCard: {
    padding: space[3],
    gap: space[3],
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  popupTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  header: {
    gap: 2,
    paddingBottom: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space[2],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  openTriggerCard: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  fillButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
  },
  submittedCard: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  submittedText: { flex: 1 },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
  },
  cancelledRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
});
