import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProposalBodyDto,
  ProposalDto,
  SendProposalWhatsappResponseDto,
} from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { PhoneField } from '@/components/ui/phone-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { SectionGate } from '@/components/ui/section-gate';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { useLeadWork } from '../leads/use-leads';
import { getLead } from '@/lib/api/endpoints/leads';
import {
  addProposalFile,
  sendProposalWhatsapp,
  signProposalFileUpload,
} from '@/lib/api/endpoints/proposals';
import { postToTicket } from '@/lib/api/upload';
import { addDays, businessDate, formatINR, formatPhone } from '@/lib/format';
import { normalizePhone, openLink } from '@/lib/phone';
import { emptyQuote, parseRupees, quoteToBody, quoteTotals, type QuoteForm } from '@/lib/quotation';
import { newRequestId } from '@/lib/request-id';
import { isQuotationTemplate, slotLabel, templatePayload } from '@/lib/whatsapp-template';
import {
  classifyProposalFileKind,
  extensionOf,
  niceProposalFileName,
  resourceTypeForProposalFile,
  validateProposalDocument,
} from './proposal-file-helpers';
import { CubicleMarket, CubicleTerms, useCubicle } from './cubicle';
import { QuotationEditor } from './quotation-editor';
import { useCreateProposal, useWhatsappTemplates } from './use-proposals';

const VALID_DAYS = 30;
const MAX_FILES = 20;

type Mode = 'build' | 'upload';
type Picked = { key: string; uri: string; name: string; type: string; size?: number };

export function NewProposalScreen() {
  return (
    <SectionGate section="proposals">
      <NewProposal />
    </SectionGate>
  );
}

/**
 * New proposal in one place, like the web: build the quotation here (items, rates, GST, PDF) or
 * upload one you already have (amount and files), confirm the number, and send on WhatsApp.
 */
function NewProposal() {
  const { leadId, estimateId } = useLocalSearchParams<{ leadId: string; estimateId?: string }>();
  const estimates = useLeadWork(leadId, 'ESTIMATE', false, !!estimateId);
  const estimate = estimates.data?.find((d) => d.id === estimateId && d.final && !d.deletedAt);
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = estimate?.media.filter((m) => selected.includes(m.publicId)) ?? [];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const create = useCreateProposal();
  const leadQ = useQuery({
    queryKey: ['leads', 'detail', leadId],
    queryFn: ({ signal }) => getLead(leadId, signal),
    enabled: !!leadId,
  });

  const [mode, setMode] = useState<Mode>(estimateId ? 'upload' : 'build');
  const [standardQuote, setStandardQuote] = useState<QuoteForm>(emptyQuote);
  // Null until picked: a lead interested in cubicles starts on the cubicle quotation.
  const [pickedCubicle, setPickedCubicle] = useState<boolean | null>(null);
  const [amount, setAmount] = useState('');
  const [files, setFiles] = useState<Picked[]>([]);
  const [phone, setPhone] = useState<string | null>(null);
  const [attachPdf, setAttachPdf] = useState(true);
  const [docValues, setDocValues] = useState<Record<string, string>>({});
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Once the proposal exists the form is locked; a retry re-sends it and never creates a second.
  const [created, setCreated] = useState<ProposalDto | null>(null);
  const [filesDone, setFilesDone] = useState(false);
  const [result, setResult] = useState<SendProposalWhatsappResponseDto | null>(null);
  const [copied, setCopied] = useState(false);
  const requestId = useRef(newRequestId());

  const lead = leadQ.data;
  const isCubicle =
    pickedCubicle ?? lead?.productsOfInterest.some((k) => k.includes('CUBICLE')) ?? false;
  const forCubicle = mode === 'build' && isCubicle;
  const cubicle = useCubicle(lead?.country ?? 'IN', forCubicle);
  const quote = forCubicle ? cubicle.quote : standardQuote;
  const firstName = lead ? (lead.name.split(/\s+/)[0] ?? lead.name) : '';
  const phoneValue = phone ?? lead?.phone ?? '';
  const phoneOk = normalizePhone(phoneValue) !== null;
  const busy = stage !== '' || create.isPending;
  const locked = busy || !!created;

  const templatesQ = useWhatsappTemplates(mode === 'build');
  const docTemplate = (templatesQ.data ?? []).find(isQuotationTemplate) ?? null;
  const docExtra = (docTemplate?.variables ?? []).filter(
    (v) => !v.id.startsWith('button.') && v.id !== 'body.1',
  );
  const usePdf = mode === 'build' && attachPdf && !!docTemplate;

  const totals = quoteTotals(quote);
  const parsedAmount = parseRupees(amount);
  const total = mode === 'build' ? totals.total : parsedAmount.ok ? parsedAmount.value : null;

  const addPicked = (picked: Picked[]) => {
    const bad = picked.map((f) => validateProposalDocument(f)).find(Boolean);
    setError(bad ?? null);
    setFiles((cur) => [...cur, ...picked.filter((f) => !validateProposalDocument(f))].slice(0, MAX_FILES));
  };

  const pickPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Allow photo access in Settings to attach photos.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_FILES - files.length,
      quality: 0.7,
      exif: false,
    });
    if (res.canceled) return;
    addPicked(
      res.assets.map((a) => ({
        key: newRequestId(),
        uri: a.uri,
        name: a.fileName ?? `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}`,
        type: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg'),
        size: a.fileSize,
      })),
    );
  };

  const pickDocuments = async () => {
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' });
    if (res.canceled) return;
    addPicked(
      res.assets.map((a) => ({
        key: newRequestId(),
        uri: a.uri,
        name: a.name,
        type: a.mimeType ?? 'application/octet-stream',
        size: a.size,
      })),
    );
  };

  const attach = async (p: ProposalDto) => {
    let n = 0;
    for (const f of files) {
      n += 1;
      setStage(`Uploading file ${n} of ${files.length}…`);
      const ticket = await signProposalFileUpload(p.id);
      const up = await postToTicket(ticket, { uri: f.uri, name: f.name, type: f.type }, () => undefined);
      const kind = classifyProposalFileKind({ name: f.name, mimeType: f.type });
      const ext = extensionOf(f.name) ?? up.format?.toLowerCase();
      await addProposalFile(p.id, {
        name: niceProposalFileName(f.name, 'File'),
        kind,
        publicId: up.public_id,
        ...(ext ? { format: ext } : {}),
        ...(up.bytes || f.size ? { bytes: up.bytes ?? f.size } : {}),
        resourceType: resourceTypeForProposalFile(kind, up.resource_type),
      });
    }
  };

  const send = async () => {
    setError(null);
    const to = normalizePhone(phoneValue);
    if (!to || !lead) return setError('Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977).');
    let body:
      | Pick<
          CreateProposalBodyDto,
          'estimate' | 'items' | 'discount' | 'gstPercent' | 'quotedAmount' | 'cubicle' | 'terms' | 'productTypes'
        >
      | undefined;
    if (!created) {
      if (mode === 'build') {
        const q = quoteToBody(quote, forCubicle ? cubicle.options : null);
        if (!q.ok) return setError(q.error);
        body = { items: q.items, discount: q.discount, gstPercent: q.gstPercent };
        if (forCubicle) {
          const c = cubicle.body();
          if (!c.ok) return setError(c.error);
          body = { ...body, cubicle: c.cubicle, terms: c.terms, productTypes: c.productTypes };
        }
      } else {
        if (!parsedAmount.ok) return setError(parsedAmount.error);
        if (estimateId && !chosen.length) return setError('Choose an estimate file to share.');
        if (!chosen.length && files.length === 0 && parsedAmount.value === null)
          return setError('Add the quotation file or enter the quoted amount.');
        body = {
          ...(estimateId && { estimate: { id: estimateId, publicIds: chosen.map((m) => m.publicId) } }),
          items: [],
          discount: 0,
          gstPercent: 0,
          ...(parsedAmount.value !== null ? { quotedAmount: parsedAmount.value } : {}),
        };
      }
    }
    try {
      let p = created;
      if (!p) {
        setStage('Creating…');
        p = await create.mutateAsync({
          leadId: lead.id,
          kind: 'FILES',
          title: 'Quotation',
          validUntil: new Date(addDays(businessDate(), VALID_DAYS)),
          ...body!,
        });
        setCreated(p);
      }
      if (!filesDone) {
        if (files.length > 0) await attach(p);
        setFilesDone(true);
      }
      setStage('Sending…');
      const same = to === normalizePhone(lead.phone);
      const res = await sendProposalWhatsapp(p.id, {
        requestId: requestId.current,
        ...(same ? {} : { phone: to }),
        ...(usePdf && docTemplate
          ? {
              attachPdf: true,
              template: templatePayload(
                docTemplate,
                Object.fromEntries(docExtra.map((v) => [v.id, docValues[v.id] ?? ''])),
                firstName,
                '',
              ),
            }
          : {}),
      });
      setResult(res);
    } catch (e) {
      requestId.current = newRequestId();
      setError(
        (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.') +
          (created ? ' Nothing was lost: press Send to try again.' : ''),
      );
    } finally {
      setStage('');
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
  };

  const header = (
    <Stack.Screen options={{ headerShown: true, title: 'New proposal', headerShadowVisible: false, headerTintColor: colors.primary }} />
  );

  if (result && created) {
    const sent = result.delivery !== 'not_configured';
    return (
      <>
        {header}
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: space[4], paddingBottom: insets.bottom + space[8] }}
        >
          <Card style={{ gap: space[3], alignItems: 'center' }}>
            <Feather name="check-circle" size={32} color={colors.primary} />
            <Text variant="section">{sent ? `Sent to ${formatPhone(result.sentTo)}` : 'Ready to share'}</Text>
            <Text muted style={{ textAlign: 'center' }}>
              {sent
                ? 'The lead is now “Proposal sent”. You will see here when they open it.'
                : 'WhatsApp sending is not set up, so nothing was sent. Share the link yourself.'}
            </Text>
            <Text variant="caption" selectable style={{ textAlign: 'center' }}>{result.publicUrl}</Text>
            <Button
              title={copied ? 'Link copied' : 'Copy link'}
              variant="outline"
              onPress={() => void Clipboard.setStringAsync(result.publicUrl).then(() => setCopied(true))}
              fullWidth
            />
            {!sent ? (
              <Button
                title="Open WhatsApp"
                variant="outline"
                onPress={() =>
                  void openLink(result.whatsappUrl).then((ok) => {
                    if (!ok) Alert.alert('Could not open WhatsApp', 'Copy the link and share it manually.');
                  })
                }
                fullWidth
              />
            ) : null}
            <Button
              title="View proposal"
              onPress={() => router.replace({ pathname: '/proposals/[id]', params: { id: created.id } } as Href)}
              fullWidth
            />
          </Card>
        </ScrollView>
      </>
    );
  }

  return (
    <>
      {header}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: space[4], gap: space[4], paddingBottom: insets.bottom + space[8] }}
        >
          {estimateId ? (
            <View style={{ gap: space[3] }}>
              <Text variant="label">Choose final estimate files for {lead?.name ?? 'the client'}</Text>
              <Text muted>Review each file before sharing. Exclude internal costs, margins and supplier details.</Text>
              {estimates.isPending ? <Text muted>Loading estimate…</Text> : !estimate?.media.length ? (
                <Text color={colors.destructive}>Estimate unavailable. Return to the lead and check the final estimate.</Text>
              ) : estimate.media.map((m) => (
                <View key={m.publicId} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                  <Switch
                    accessibilityLabel={`Share ${m.fileName ?? 'estimate file'}`}
                    value={selected.includes(m.publicId)}
                    disabled={locked}
                    onValueChange={(checked) => setSelected((ids) => checked
                      ? [...ids, m.publicId] : ids.filter((id) => id !== m.publicId))}
                  />
                  <Text style={{ flex: 1 }}>{m.fileName ?? 'Estimate file'}</Text>
                  <Button title="Preview" size="sm" variant="outline" onPress={async () => {
                    if (!(await openLink(m.url))) Alert.alert('Could not open file', 'Try again before sharing.');
                  }} />
                </View>
              ))}
            </View>
          ) : (
            <>
              <Text muted>
                {lead ? `Send ${lead.name} a quotation: build it here, or upload one you already have.` : leadQ.isError ? 'Could not load this lead.' : ' '}
              </Text>

              <View style={styles.modes} accessibilityRole="radiogroup">
                {(
                  [
                    ['build', 'Quotation builder', 'Items, rates, GST, PDF'],
                    ['upload', 'Upload quotation', 'Amount and files'],
                  ] as const
                ).map(([m, label, hint]) => {
                  const active = mode === m;
                  return (
                    <PressableScale
                      key={m}
                      disabled={locked}
                      onPress={() => {
                        setMode(m);
                        setError(null);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      style={[styles.mode, active && styles.modeActive]}
                    >
                      <Text variant="label" style={{ fontFamily: active ? font.semibold : font.medium }}>{label}</Text>
                      <Text variant="caption" muted>{hint}</Text>
                    </PressableScale>
                  );
                })}
              </View>
            </>
          )}
          {mode === 'build' ? (
            <View style={{ gap: space[3] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <Text variant="label" style={{ flex: 1 }}>Quotation for</Text>
                {([false, true] as const).map((c) => (
                  <Chip
                    key={String(c)}
                    label={c ? 'Cubicle' : 'Normal'}
                    active={isCubicle === c}
                    onPress={() => {
                      if (!locked) setPickedCubicle(c);
                    }}
                  />
                ))}
              </View>
              {forCubicle ? (
                <>
                  <CubicleMarket cubicle={cubicle} disabled={locked} />
                  <QuotationEditor
                    value={cubicle.quote}
                    onChange={cubicle.setQuote}
                    disabled={locked}
                    cubicle={cubicle.options}
                  />
                  <CubicleTerms cubicle={cubicle} disabled={locked} />
                </>
              ) : (
                <QuotationEditor value={standardQuote} onChange={setStandardQuote} disabled={locked} />
              )}
            </View>
          ) : (
            <View style={{ gap: space[3] }}>
              <View style={{ gap: space[1] }}>
                <Text variant="caption" muted>Final quoted amount (₹)</Text>
                <TextInput
                  value={amount}
                  onChangeText={(v) => setAmount(v.replace(/[^0-9,\s]/g, ''))}
                  editable={!locked}
                  keyboardType="number-pad"
                  placeholder="e.g. 450000"
                  placeholderTextColor={colors.placeholder}
                  style={styles.input}
                  accessibilityLabel="Quoted amount"
                />
                <Text variant="caption" muted>Becomes the project’s order value when the lead is won.</Text>
              </View>
              <Text variant="caption" muted>Attachments · PDF, images, videos or documents (up to 25 MB each)</Text>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <View style={{ flex: 1 }}>
                  <Button title="Photos / videos" variant="outline" disabled={locked || files.length >= MAX_FILES} onPress={() => void pickPhotos()} fullWidth />
                </View>
                <View style={{ flex: 1 }}>
                  <Button title="PDF / files" variant="outline" disabled={locked || files.length >= MAX_FILES} onPress={() => void pickDocuments()} fullWidth />
                </View>
              </View>
              {files.map((f) => (
                <View key={f.key} style={styles.fileRow}>
                  <Feather name="file-text" size={16} color={colors.inkDeep} />
                  <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>{f.name}</Text>
                  <PressableScale
                    disabled={locked}
                    onPress={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${f.name}`}
                    hitSlop={8}
                  >
                    <Feather name="x" size={18} color={colors.destructive} />
                  </PressableScale>
                </View>
              ))}
            </View>
          )}

          <View style={{ gap: space[1] }}>
            <Text variant="caption" muted>Send to</Text>
            <PhoneField value={phoneValue} onChangeText={setPhone} accessibilityLabel="WhatsApp number" />
            <Text variant="caption" muted>
              {lead ? `${lead.name}’s number. Changing it only affects this message.` : ' '}
            </Text>
            {phoneValue && !phoneOk ? (
              <Text variant="caption" color={colors.destructive}>
                Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977)
              </Text>
            ) : null}
          </View>

          {mode === 'build' && docTemplate ? (
            <View style={{ gap: space[2] }}>
              <View style={styles.switchRow}>
                <Text style={{ flex: 1 }}>Attach the quotation as a PDF</Text>
                <Switch value={attachPdf} onValueChange={setAttachPdf} disabled={locked} />
              </View>
              {usePdf
                ? docExtra.map((v) => (
                    <View key={v.id} style={{ gap: space[1] }}>
                      <Text variant="caption" muted>{slotLabel(v.id)}</Text>
                      <TextInput
                        value={docValues[v.id] ?? ''}
                        onChangeText={(t) => setDocValues((s) => ({ ...s, [v.id]: t }))}
                        editable={!locked}
                        style={styles.input}
                        accessibilityLabel={slotLabel(v.id)}
                      />
                    </View>
                  ))
                : null}
            </View>
          ) : null}

          <View style={styles.totalBar}>
            <View>
              <Text variant="caption" muted>{mode === 'build' ? 'Grand total' : 'Quoted amount'}</Text>
              <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>{total !== null ? formatINR(total) : '—'}</Text>
            </View>
          </View>

          {error ? <Text variant="caption" color={colors.destructive} accessibilityRole="alert">{error}</Text> : null}
          <Button
            title={stage || 'Send on WhatsApp'}
            size="lg"
            loading={busy}
            disabled={busy || !lead || !phoneOk || (!!estimateId && !created && !chosen.length)}
            onPress={() => void send()}
            fullWidth
          />
          <Button
            title="Send a brochure instead"
            variant="ghost"
            disabled={locked}
            onPress={() => router.replace({ pathname: '/proposals/brochure', params: { leadId } } as unknown as Href)}
            fullWidth
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </>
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
  modes: { flexDirection: 'row', gap: space[2] },
  mode: {
    flex: 1,
    gap: 2,
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  modeActive: { borderColor: colors.tealStrong, backgroundColor: colors.card },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  totalBar: {
    padding: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.pageSoft,
  },
});
