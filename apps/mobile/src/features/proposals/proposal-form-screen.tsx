import { canDeleteProposal } from '@vastu/contracts';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import type React from 'react';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_PROPOSAL_TEMPLATE_KEY,
  updateProposalBodySchema,
  type ProposalDto,
  type ProposalKind,
} from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PressableScale } from '@/components/ui/pressable-scale';
import { SectionGate } from '@/components/ui/section-gate';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { STATUS_LABEL, STATUS_TONE } from '@/features/leads/lead-meta';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ApiError, NetworkError } from '@/lib/api/client';
import { listLeads } from '@/lib/api/endpoints/leads';
import { useSession } from '@/lib/auth/session';
import { addDays, businessDate, formatPhone } from '@/lib/format';
import { quoteFromProposal, quoteToBody, type QuoteForm } from '@/lib/quotation';
import { NewProposalScreen } from './new-proposal-screen';
import { ProposalPreview } from './proposal-preview';
import { QuotationEditor } from './quotation-editor';
import {
  useDeleteProposal,
  useProposalDetail,
  useProposalTemplates,
  useUpdateProposal,
} from './use-proposals';

function addDaysYmd(days: number): string {
  return addDays(businessDate(), days);
}

/** Create (?leadId, or pick a lead) or edit a DRAFT (/proposals/edit/[id]). */
export function ProposalFormScreen() {
  return (
    <SectionGate section="proposals">
      <FormRouter />
    </SectionGate>
  );
}

function FormRouter() {
  const { id, leadId } = useLocalSearchParams<{ id?: string; leadId?: string }>();
  if (id) return <EditLoader id={id} />;
  // A new proposal is built (or uploaded) and sent from one screen; a brochure has its own.
  if (leadId) return <NewProposalScreen />;
  return <LeadPicker />;
}

function EditLoader({ id }: { id: string }) {
  const q = useProposalDetail(id);
  if (q.isPending) return <QueryLoading query={q}><Loading /></QueryLoading>;
  if (hasReadError(q) || !q.data) {
    return (
      <Centered>
        <Text muted>Could not load this proposal.</Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </Centered>
    );
  }
  if (q.data.status !== 'DRAFT') {
    return (
      <Centered>
        <Text muted style={{ textAlign: 'center' }}>
          This proposal has been sent and is frozen. Duplicate it into a new draft to change it.
        </Text>
      </Centered>
    );
  }
  return <ProposalForm existing={q.data} />;
}

function Loading() {
  return (
    <View style={{ padding: space[4], gap: space[3], backgroundColor: colors.background, flex: 1 }}>
      <Skeleton height={28} width="60%" />
      <Skeleton height={160} />
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[3],
        padding: space[6],
        backgroundColor: colors.background,
      }}
    >
      {children}
    </View>
  );
}

/** No ?leadId: choose the lead this proposal is for. */
function LeadPicker() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search.trim(), 300);
  const q = useQuery({
    queryKey: ['leads', 'picker', term],
    queryFn: ({ signal }) => listLeads({ page: 1, pageSize: 20, search: term || undefined }, signal),
  });
  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, title: 'New proposal', headerShadowVisible: false, headerTintColor: colors.primary }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space[4], gap: space[3] }}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="section">Which lead is this for?</Text>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name or phone"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="Search leads"
          style={styles.input}
        />
        {<><QueryRefreshNotice query={q} />{q.isPending ? <QueryLoading query={q}><Skeleton height={64} /></QueryLoading> : null}</>}
        {hasReadError(q) ? <Text color={colors.destructive}>Could not load leads.</Text> : null}
        {q.data?.items.length === 0 ? <Text muted>No leads found.</Text> : null}
        {q.data?.items.map((l) => (
          <PressableScale
            key={l.id}
            accessibilityLabel={`Create proposal for ${l.name}`}
            onPress={() => router.push({ pathname: '/proposals/new', params: { leadId: l.id } } as unknown as Href)}
          >
            <Card style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
                <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                  {l.name}
                </Text>
                <Badge label={STATUS_LABEL[l.status]} t={STATUS_TONE[l.status]} />
              </View>
              <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                {formatPhone(l.phone)}
                {l.city ? ` · ${l.city}` : ''}
              </Text>
            </Card>
          </PressableScale>
        ))}
      </ScrollView>
    </>
  );
}

/** Edit a DRAFT. New proposals and brochures are made on their own screens. */
function ProposalForm({ existing }: { existing: ProposalDto }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useSession();
  const update = useUpdateProposal(existing.id);
  const delMut = useDeleteProposal();
  const templatesQ = useProposalTemplates();
  const [kind] = useState<ProposalKind>(existing.kind);
  // A quotation (items, rates, GST) is edited with the builder; an uploaded one by its amount.
  const isQuotation = existing.kind === 'FILES' && existing.items.length > 0;
  const [quote, setQuote] = useState<QuoteForm>(() => quoteFromProposal(existing));
  const [templateKey, setTemplateKey] = useState(
    existing?.templateKey ?? DEFAULT_PROPOSAL_TEMPLATE_KEY,
  );
  const [title, setTitle] = useState(existing?.title ?? '');
  const [quotedAmount, setQuotedAmount] = useState(
    existing?.quotedAmount !== null && existing?.quotedAmount !== undefined
      ? String(existing.quotedAmount)
      : '',
  );
  const [siteAddress, setSiteAddress] = useState(existing?.customer.siteAddress ?? '');
  const [validDate, setValidDate] = useState(
    existing?.validUntil ? existing.validUntil.slice(0, 10) : addDaysYmd(15),
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [terms, setTerms] = useState(existing?.terms ?? '');
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const customerName = existing.customer.name;
  const customerPhone = existing.customer.phone;
  const customerCity = existing.customer.city;
  const templates = templatesQ.data?.items ?? [];
  const canDeleteDraft = !!existing && canDeleteProposal(user);

  const cleanQuoted = quotedAmount.replace(/[,\s]/g, '').trim();
  const parsedQuoted: number | null | 'invalid' =
    cleanQuoted === '' ? null : /^\d+$/.test(cleanQuoted) ? Number(cleanQuoted) : 'invalid';

  const parsedValidUntil = (): string | null | 'invalid' => {
    const clean = validDate.trim();
    if (!clean) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 'invalid';
    const d = new Date(`${clean}T23:59:59.000Z`);
    return Number.isNaN(d.getTime()) ? 'invalid' : d.toISOString();
  };

  const submit = (openSendAfter = false) => {
    setError(null);
    const validIso = parsedValidUntil();
    if (validIso === 'invalid') {
      setError('Valid until must be YYYY-MM-DD (or leave empty).');
      return;
    }
    const q = isQuotation ? quoteToBody(quote) : null;
    if (q && !q.ok) {
      setError(q.error);
      return;
    }
    if (kind === 'FILES' && !isQuotation && parsedQuoted === 'invalid') {
      setError('Quoted amount must be a whole rupee amount (or leave empty).');
      return;
    }
    const done = (p: ProposalDto) => {
      if (openSendAfter) {
        router.dismissTo({
          pathname: '/proposals/[id]',
          params: { id: p.id, send: '1' },
        } as Href);
      } else if (router.canGoBack()) {
        router.back();
      } else {
        router.replace({
          pathname: '/proposals/[id]',
          params: { id: p.id },
        } as Href);
      }
    };

    {
      const payload =
        kind === 'FILES'
          ? {
              title: title.trim(),
              ...(q?.ok
                ? { items: q.items, discount: q.discount, gstPercent: q.gstPercent }
                : { quotedAmount: parsedQuoted === 'invalid' ? null : parsedQuoted }),
              validUntil: validIso,
              siteAddress: siteAddress.trim() || null,
              notes: notes.trim() || null,
              terms: terms.trim() || null,
            }
          : {
              title: title.trim(),
              templateKey,
              // A brochure carries no pricing: clear anything an older app version saved.
              ...(existing.items.length > 0 ? { items: [], discount: 0 } : {}),
              validUntil: validIso,
              siteAddress: siteAddress.trim() || null,
              notes: notes.trim() || null,
              terms: terms.trim() || null,
            };
      const r = updateProposalBodySchema.safeParse(payload);
      if (!r.success) {
        setError(r.error.issues[0]?.message ?? 'Check the form.');
        return;
      }
      update.mutate(r.data, { onSuccess: done });
    }
  };

  const confirmDeleteDraft = () => {
    if (!existing) return;
    Alert.alert(`Delete ${existing.number}?`, 'This draft will be permanently deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          delMut.mutate(existing.id, {
            onSuccess: () => {
              if (router.canDismiss()) {
                router.dismiss(2);
              } else if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/proposals' as Href);
              }
            },
            onError: (err) =>
              Alert.alert('Could not delete', err instanceof ApiError ? err.message : 'Try again.'),
          }),
      },
    ]);
  };

  const mutation = update;
  const apiError = mutation.error
    ? mutation.error instanceof NetworkError
      ? 'Connection lost. Check your internet and try again.'
      : mutation.error.message
    : null;

  const previewValidIso = parsedValidUntil();
  const previewQuote = isQuotation && previewOpen ? quoteToBody(quote) : null;

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: existing ? `Edit ${existing.number}` : 'New proposal',
          headerShadowVisible: false,
          headerTintColor: colors.primary,
        }}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: space[4], paddingBottom: insets.bottom + space[8], gap: space[4] }}
        >
          {customerName ? (
            <Card style={{ gap: 2 }}>
              <Text variant="caption" muted>
                Customer
              </Text>
              <Text variant="label">{customerName}</Text>
              {customerPhone ? (
                <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                  {formatPhone(customerPhone)}
                  {customerCity ? ` · ${customerCity}` : ''}
                </Text>
              ) : null}
            </Card>
          ) : null}

          {kind === 'BROCHURE' && templates.length > 0 ? (
            <Field label="Template">
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: space[2] }}>
                  {templates.map((t) => {
                    const active = templateKey === t.key;
                    return (
                      <PressableScale
                        key={t.key}
                        onPress={() => setTemplateKey(t.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          variant="caption"
                          color={active ? colors.primaryForeground : colors.inkDeep}
                          style={{ fontFamily: active ? font.semibold : font.medium }}
                        >
                          {t.name}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              </ScrollView>
            </Field>
          ) : null}

          <Field label="Title">
            <TextInput value={title} onChangeText={setTitle} placeholder={kind === 'BROCHURE' ? 'Vastu Kitchen brochure' : 'Design proposal'} placeholderTextColor={colors.placeholder} style={styles.input} accessibilityLabel="Title" />
          </Field>
          <Field label="Site address (optional)">
            <TextInput
              value={siteAddress}
              onChangeText={setSiteAddress}
              style={styles.input}
              accessibilityLabel="Site address"
            />
          </Field>

          {isQuotation ? (
            <QuotationEditor value={quote} onChange={setQuote} disabled={update.isPending} />
          ) : kind === 'FILES' ? (
            <Field label="Quoted amount (Rs, optional)">
              <TextInput
                value={quotedAmount}
                onChangeText={(v) => setQuotedAmount(v.replace(/[^0-9,\s]/g, ''))}
                keyboardType="number-pad"
                placeholder="e.g. 4,50,000"
                placeholderTextColor={colors.placeholder}
                style={styles.input}
                accessibilityLabel="Quoted amount"
              />
            </Field>
          ) : null}
          <Field label="Valid until (optional, YYYY-MM-DD)">
            <TextInput
              value={validDate}
              onChangeText={setValidDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.placeholder}
              style={styles.input}
              accessibilityLabel="Valid until date"
            />
            <View style={styles.chipWrap}>
              <PressableScale onPress={() => setValidDate(addDaysYmd(7))} style={styles.chip}>
                <Text variant="caption" color={colors.inkDeep}>
                  +7 days
                </Text>
              </PressableScale>
              <PressableScale onPress={() => setValidDate(addDaysYmd(15))} style={styles.chip}>
                <Text variant="caption" color={colors.inkDeep}>
                  +15 days
                </Text>
              </PressableScale>
              <PressableScale onPress={() => setValidDate(addDaysYmd(30))} style={styles.chip}>
                <Text variant="caption" color={colors.inkDeep}>
                  +30 days
                </Text>
              </PressableScale>
              {validDate ? (
                <PressableScale onPress={() => setValidDate('')} style={styles.chip}>
                  <Text variant="caption" color={colors.destructive}>
                    Clear
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          </Field>
          <Field label="Notes (optional)">
            <TextInput
              value={notes}
              onChangeText={setNotes}
              multiline
              style={[styles.input, { height: 96, paddingTop: space[2], textAlignVertical: 'top' }]}
              accessibilityLabel="Notes"
            />
          </Field>
          <Field label="Terms & conditions (optional — blank uses company default)">
            <TextInput
              value={terms}
              onChangeText={setTerms}
              multiline
              style={[styles.input, { height: 112, paddingTop: space[2], textAlignVertical: 'top' }]}
              accessibilityLabel="Terms and conditions"
            />
          </Field>

          {error || apiError ? (
            <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
              {error ?? apiError}
            </Text>
          ) : null}
          <Button
            title="Save & send on WhatsApp"
            size="lg"
            loading={mutation.isPending}
            onPress={() => submit(true)}
            fullWidth
          />
          <Button
            title={existing ? 'Save draft' : 'Create draft'}
            variant="outline"
            size="lg"
            loading={mutation.isPending}
            onPress={() => submit(false)}
            fullWidth
          />
          {kind === 'BROCHURE' || isQuotation ? (
            <Button title="Preview" variant="ghost" onPress={() => setPreviewOpen(true)} fullWidth />
          ) : null}
          {canDeleteDraft ? (
            <Button
              title="Delete draft"
              variant="ghost"
              loading={delMut.isPending}
              onPress={confirmDeleteDraft}
              fullWidth
            />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <ProposalPreview
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        data={{
          number: existing?.number ?? null,
          title: title.trim(),
          customerName,
          customerPhone: customerPhone ? formatPhone(customerPhone) : null,
          city: customerCity,
          siteAddress: siteAddress.trim() || null,
          // A brochure has no prices; a quotation previews the lines being edited.
          items: previewQuote?.ok ? previewQuote.items.map((i) => ({ ...i, unit: i.unit ?? 'nos' })) : [],
          discount: previewQuote?.ok ? previewQuote.discount : 0,
          gstPercent: previewQuote?.ok ? previewQuote.gstPercent : 0,
          notes: notes.trim() || null,
          terms: terms.trim() || null,
          validUntil: previewValidIso && previewValidIso !== 'invalid' ? previewValidIso : null,
        }}
      />
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="caption" muted>
        {label}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
    marginTop: 4,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.tealStrong,
    borderColor: colors.tealStrong,
  },
  orderBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
