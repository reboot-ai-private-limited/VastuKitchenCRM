import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProposalDto, SendProposalWhatsappResponseDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PhoneField } from '@/components/ui/phone-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { RoleGate } from '@/components/ui/role-gate';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { getLead } from '@/lib/api/endpoints/leads';
import {
  addProposalFile,
  sendProposalWhatsapp,
  signProposalFileUpload,
} from '@/lib/api/endpoints/proposals';
import { postToTicket } from '@/lib/api/upload';
import { formatPhone } from '@/lib/format';
import { normalizePhone, openLink } from '@/lib/phone';
import { newRequestId } from '@/lib/request-id';
import {
  fillableSlots,
  isBrochureTemplate,
  renderTemplatePreview,
  slotLabel,
} from '@/lib/whatsapp-template';
import { classifyProposalFileKind, extensionOf, niceProposalFileName } from './proposal-file-helpers';
import { useCreateProposal, useWhatsappTemplates } from './use-proposals';

const MAX_FILES = 10;
const MAX_BYTES = 10 * 1024 * 1024;

type Picked = { key: string; uri: string; name: string; type: string; size?: number; isImage: boolean };

export function BrochureSendScreen() {
  return (
    <RoleGate roles={['ADMIN', 'SALES']}>
      <BrochureSend />
    </RoleGate>
  );
}

/**
 * Send brochure, the same three steps as the web: pick a brochure template, add photos or a PDF
 * (with an optional note for the page), confirm the number. It creates the brochure, uploads the
 * files, then sends the template on WhatsApp. The first photo becomes the template's cover image.
 */
function BrochureSend() {
  const { leadId } = useLocalSearchParams<{ leadId: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const leadQ = useQuery({
    queryKey: ['leads', 'detail', leadId],
    queryFn: ({ signal }) => getLead(leadId, signal),
    enabled: !!leadId,
  });
  const templatesQ = useWhatsappTemplates(true);
  const create = useCreateProposal();
  const qc = useQueryClient();

  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Picked[]>([]);
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ proposalId: string; res: SendProposalWhatsappResponseDto } | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = stage !== '';

  const lead = leadQ.data;
  const firstName = lead ? (lead.name.split(/\s+/)[0] ?? lead.name) : '';
  const phoneValue = phone ?? lead?.phone ?? '';
  const phoneOk = normalizePhone(phoneValue) !== null;

  const brochures = (templatesQ.data ?? []).filter(isBrochureTemplate);
  const template = brochures.find((t) => t.id === templateId) ?? null;
  const fillable = template ? fillableSlots(template) : [];
  const valueOf = (id: string) => (values[id] ?? (id === 'body.1' ? firstName : '')).trim();
  // {{1}} is the customer's first name; only the other slots are asked for.
  const extra = fillable.filter((v) => v.id !== 'body.1');
  const missing = fillable.filter((v) => !valueOf(v.id));
  const canSend = !!template && missing.length === 0 && files.length > 0 && phoneOk && !busy && !!lead;

  const addFiles = (picked: Picked[]) => {
    const tooBig = picked.some((f) => f.size && f.size > MAX_BYTES);
    const ok = picked.filter((f) => !f.size || f.size <= MAX_BYTES);
    setError(tooBig ? 'Files must be 10 MB or smaller.' : null);
    setFiles((cur) => [...cur, ...ok].slice(0, MAX_FILES));
  };

  const pickPhotos = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Allow photo access in Settings to add photos.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_FILES - files.length,
      quality: 0.7,
      exif: false,
    });
    if (res.canceled) return;
    addFiles(
      res.assets.map((a) => ({
        key: newRequestId(),
        uri: a.uri,
        name: a.fileName ?? `photo-${Date.now()}.jpg`,
        type: a.mimeType ?? 'image/jpeg',
        size: a.fileSize,
        isImage: true,
      })),
    );
  };

  const pickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: 'application/pdf',
    });
    if (res.canceled) return;
    addFiles(
      res.assets.map((a) => ({
        key: newRequestId(),
        uri: a.uri,
        name: a.name,
        type: a.mimeType ?? 'application/pdf',
        size: a.size,
        isImage: false,
      })),
    );
  };

  const send = async () => {
    if (!template || !lead) return;
    const to = normalizePhone(phoneValue);
    if (!to) return;
    setError(null);
    try {
      setStage('Creating brochure…');
      let proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        title: template.name.replace(/[_-]+/g, ' '),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(message.trim() ? { notes: message.trim() } : {}),
      });
      let n = 0;
      for (const f of files) {
        n += 1;
        setStage(`Uploading file ${n} of ${files.length}…`);
        const ticket = await signProposalFileUpload(proposal.id);
        const up = await postToTicket(ticket, { uri: f.uri, name: f.name, type: f.type }, () => undefined);
        const kind = classifyProposalFileKind({ name: f.name, mimeType: f.type });
        const ext = extensionOf(f.name) ?? up.format?.toLowerCase();
        proposal = await addProposalFile(proposal.id, {
          name: niceProposalFileName(f.name, 'Photo'),
          kind,
          publicId: up.public_id,
          ...(ext ? { format: ext } : {}),
          ...(up.bytes ? { bytes: up.bytes } : {}),
          resourceType: kind === 'IMAGE' ? 'image' : 'raw',
        });
      }

      const variables: Record<string, string> = {};
      for (const v of template.variables) {
        variables[v.id] = v.id.startsWith('button.') ? '' : valueOf(v.id);
      }
      // Only a template with an image header has a cover; the first photo fills it.
      const cover =
        template.headerMedia?.format === 'IMAGE'
          ? proposal.files.find((x) => x.kind === 'IMAGE')?.url
          : undefined;
      setStage('Sending on WhatsApp…');
      const same = to === normalizePhone(lead.phone);
      const res = await sendProposalWhatsapp(proposal.id, {
        requestId,
        ...(same ? {} : { phone: to }),
        template: { id: template.id, variables, ...(cover ? { headerMediaLink: cover } : {}) },
      });
      setResult({ proposalId: proposal.id, res });
    } catch (e) {
      setRequestId(newRequestId());
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setStage('');
      // The server freezes the brochure before it tries WhatsApp, so refresh even after a failure.
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
  };

  const preview = template
    ? renderTemplatePreview(
        template,
        Object.fromEntries(template.variables.map((v) => [v.id, valueOf(v.id)])),
      )
    : null;

  const header = (
    <Stack.Screen
      options={{ headerShown: true, title: 'Send brochure', headerShadowVisible: false, headerTintColor: colors.primary }}
    />
  );

  if (result) {
    const { res, proposalId } = result;
    const sent = res.delivery === 'sent';
    return (
      <>
        {header}
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: space[4], gap: space[3], paddingBottom: insets.bottom + space[8] }}
        >
          <Card style={{ gap: space[3], alignItems: 'center' }}>
            <Feather name="check-circle" size={32} color={colors.primary} />
            <Text variant="section">{sent ? `Sent to ${formatPhone(res.sentTo)}` : 'Brochure is ready to share'}</Text>
            <Text muted style={{ textAlign: 'center' }}>
              {sent
                ? 'The lead is now “Brochure sent”. You will see here when they open it.'
                : 'WhatsApp sending is not set up, so nothing was sent. Share the link yourself.'}
            </Text>
            {!sent ? (
              <>
                <Text variant="caption" selectable style={{ textAlign: 'center' }}>{res.publicUrl}</Text>
                <Button
                  title={copied ? 'Link copied' : 'Copy link'}
                  variant="outline"
                  onPress={() => void Clipboard.setStringAsync(res.publicUrl).then(() => setCopied(true))}
                  fullWidth
                />
                <Button
                  title="Open WhatsApp"
                  variant="outline"
                  onPress={() =>
                    void openLink(res.whatsappUrl).then((ok) => {
                      if (!ok) Alert.alert('Could not open WhatsApp', 'Copy the link and share it manually.');
                    })
                  }
                  fullWidth
                />
              </>
            ) : null}
            <Button
              title="View brochure"
              onPress={() => router.replace({ pathname: '/proposals/[id]', params: { id: proposalId } } as Href)}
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
          <Text muted>
            {lead ? `To ${lead.name} on WhatsApp` : leadQ.isError ? 'Could not load this lead.' : ' '}
          </Text>

          <Text variant="section">1 · Choose a brochure</Text>
          {templatesQ.isPending ? (
            <Skeleton height={48} />
          ) : templatesQ.isError ? (
            <Card style={{ gap: space[2] }}>
              <Text accessibilityRole="alert">
                {templatesQ.error instanceof ApiError && templatesQ.error.status === 403
                  ? 'Your account cannot send WhatsApp templates. Ask an admin for WhatsApp access.'
                  : 'Could not load the brochure templates.'}
              </Text>
              <Button title="Retry" variant="outline" onPress={() => void templatesQ.refetch()} />
            </Card>
          ) : brochures.length === 0 ? (
            <Text muted>
              No brochure templates yet. In WA AGENT, create and get approved a template whose name starts with
              “brochure_”.
            </Text>
          ) : (
            <View style={styles.chipWrap}>
              {brochures.map((t) => {
                const active = t.id === templateId;
                return (
                  <PressableScale
                    key={t.id}
                    onPress={() => {
                      setTemplateId(t.id);
                      setValues({});
                      setError(null);
                      setRequestId(newRequestId());
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text
                      variant="caption"
                      color={active ? colors.primaryForeground : colors.inkDeep}
                      style={{ fontFamily: active ? font.semibold : font.medium }}
                    >
                      {t.name.replace(/^brochure_/, '').replace(/[_-]+/g, ' ')}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          )}
          {extra.map((v) => (
            <View key={v.id} style={{ gap: space[1] }}>
              <Text variant="caption" muted>{slotLabel(v.id)}</Text>
              <TextInput
                value={values[v.id] ?? ''}
                onChangeText={(t) => setValues((s) => ({ ...s, [v.id]: t }))}
                style={styles.input}
                accessibilityLabel={slotLabel(v.id)}
              />
            </View>
          ))}

          <Text variant="section">2 · Add photos or a PDF</Text>
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <View style={{ flex: 1 }}>
              <Button title="Photos" variant="outline" disabled={busy || files.length >= MAX_FILES} onPress={() => void pickPhotos()} fullWidth />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="PDF" variant="outline" disabled={busy || files.length >= MAX_FILES} onPress={() => void pickPdf()} fullWidth />
            </View>
          </View>
          <Text variant="caption" muted>JPG, PNG or PDF · up to 10 MB each · up to {MAX_FILES} files. The first photo becomes the cover.</Text>
          {files.map((f) => (
            <View key={f.key} style={styles.fileRow}>
              <Feather name={f.isImage ? 'image' : 'file-text'} size={16} color={colors.inkDeep} />
              <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>{f.name}</Text>
              <PressableScale
                onPress={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${f.name}`}
                hitSlop={8}
              >
                <Feather name="x" size={18} color={colors.destructive} />
              </PressableScale>
            </View>
          ))}
          <TextInput
            value={message}
            onChangeText={setMessage}
            multiline
            maxLength={2000}
            placeholder="Add a short message for the page (optional)"
            placeholderTextColor={colors.placeholder}
            style={[styles.input, { height: 88, paddingTop: space[2], textAlignVertical: 'top' }]}
            accessibilityLabel="Message for the page"
          />

          <Text variant="section">3 · Send to</Text>
          <PhoneField value={phoneValue} onChangeText={setPhone} accessibilityLabel="WhatsApp number" />
          {!phoneOk ? (
            <Text variant="caption" color={colors.destructive}>
              Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977)
            </Text>
          ) : null}

          {preview ? (
            <View style={styles.preview}>
              <Text variant="caption" color={colors.inkMuted}>Message preview</Text>
              <Text variant="caption" color={colors.inkDeep}>{preview}</Text>
            </View>
          ) : null}

          {error ? <Text variant="caption" color={colors.destructive} accessibilityRole="alert">{error}</Text> : null}
          <Button
            title={busy ? stage : 'Send on WhatsApp'}
            size="lg"
            loading={busy}
            disabled={!canSend}
            onPress={() => void send()}
            fullWidth
          />
          <Button
            title="Send a quotation instead"
            variant="ghost"
            disabled={busy}
            onPress={() =>
              router.replace({ pathname: '/proposals/new', params: { leadId } } as unknown as Href)
            }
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
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 40,
    paddingHorizontal: space[4],
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.tealStrong, borderColor: colors.tealStrong },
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
  preview: {
    gap: space[1],
    padding: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.pageSoft,
  },
});
