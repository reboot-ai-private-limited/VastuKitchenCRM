import {
  brochureVideosSchema,
  personalizeBrochure,
  missingBrochureFields,
  type BrochureLibraryView,
  type BrochureMaster,
  TRACKED_BROCHURE_KEY,
  brochureDescriptionDefault,
  supportsTrackedBrochure,
  brochureLinkFields,
  prepareBrochureLinks,
  readBrochureLinks,
  type BrochureLinks,
  type ProposalDto,
  type SendProposalWhatsappResponseDto,
  type WhatsappTemplateDto,
} from '@vastu/contracts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSession } from '@/lib/auth/session';
import { useCallback, useState } from 'react';
import { Alert, Modal, BackHandler, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import { uploadBrochureFile } from './brochure-upload';
import * as ImagePicker from 'expo-image-picker';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppHeaderBackButton } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PhoneField } from '@/components/ui/phone-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { SectionGate } from '@/components/ui/section-gate';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { colors, font, hit, radius, space, whatsappPreview } from '@/constants/theme';
import { ApiError, request } from '@/lib/api/client';
import { getLead } from '@/lib/api/endpoints/leads';
import { addProposalFile, sendProposalWhatsapp } from '@/lib/api/endpoints/proposals';
import { formatPhone } from '@/lib/format';
import { normalizePhone, openLink } from '@/lib/phone';
import { newRequestId } from '@/lib/request-id';
import {
  brochureTitle,
  fillableSlots,
  isBrochureTemplate,
  slotLabel,
} from '@/lib/whatsapp-template';
import {
  classifyProposalFileKind,
  extensionOf,
  niceProposalFileName,
} from './proposal-file-helpers';
import { useCreateProposal, useWhatsappTemplates } from './use-proposals';

const MAX_FILES = 40;
const MAX_BYTES = 10 * 1024 * 1024;

type Picked = {
  key: string;
  uri: string;
  name: string;
  type: string;
  size?: number;
  isImage: boolean;
};

export function BrochureSendScreen() {
  return (
    <SectionGate section="proposals">
      <BrochureSend />
    </SectionGate>
  );
}

/**
 * Send brochure, matching the web flow: searchable card picker with live WhatsApp previews, then
 * editable message slots (including the customer name), photos/PDF attachments (first photo fills
 * an image cover), phone number, and live WhatsApp preview.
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

  const library = useQuery({
    queryKey: ['brochure-master'],
    queryFn: ({ signal }) =>
      request<BrochureLibraryView>('GET', '/proposals/brochure-master', undefined, { signal }),
  });
  const [showPreview, setShowPreview] = useState(false);
  const [videos, setVideos] = useState<NonNullable<BrochureMaster['videos']>>([]);
  const videoCheck = brochureVideosSchema.safeParse(videos);
  const [master, setMaster] = useState<{
    id: string;
    revision: number;
    files: BrochureMaster['files'];
    urls: BrochureLibraryView['urls'];
  }>();
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Picked[]>([]);
  const tracked = templateId === 'tracked-link';
  const [selected, setSelected] = useState('');
  const coverFile = master?.files.find((f) => f.kind === 'IMAGE');
  const masterCover = coverFile && master?.urls[coverFile.publicId];
  const eligible = (templatesQ.data ?? []).filter(supportsTrackedBrochure);
  const approved =
    eligible.find((t) => t.id === selected) ??
    (!selected && eligible.length === 1 ? eligible[0] : null);
  const [heading, setHeading] = useState('');
  const [message, setMessage] = useState('');
  const { user } = useSession();
  const [links, setLinks] = useState<BrochureLinks>({});
  const [linkStatus, setLinkStatus] = useState('');
  const { notes, saved, error: linkError } = prepareBrochureLinks(message, tracked ? links : {});
  async function reuseLinks(save: boolean) {
    if (!user || (save && linkError)) return;
    const key = 'brochure-links:' + user.id;
    try {
      if (save) {
        await AsyncStorage.setItem(key, JSON.stringify(saved));
        setLinkStatus(
          Object.keys(saved).length ? 'Links saved on this device.' : 'Saved links cleared.',
        );
      } else {
        const stored = readBrochureLinks(await AsyncStorage.getItem(key));
        if (Object.keys(stored).length) {
          setLinks(stored);
          setLinkStatus('Saved links added.');
        } else setLinkStatus('No saved links on this device.');
      }
    } catch {
      setLinkStatus('Could not access saved links on this device.');
    }
  }
  const [query, setQuery] = useState('');
  const [phone, setPhone] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    proposalId: string;
    res: SendProposalWhatsappResponseDto;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = stage !== '';

  const lead = leadQ.data;
  const firstName = lead ? (lead.name.split(/\s+/)[0] ?? lead.name) : '';
  const phoneValue = phone ?? lead?.phone ?? '';
  const phoneOk = normalizePhone(phoneValue) !== null;

  const brochures = (templatesQ.data ?? []).filter(isBrochureTemplate);
  const template = tracked
    ? (approved ?? null)
    : (brochures.find((t) => t.id === templateId) ?? null);
  const fillable = template ? fillableSlots(template) : [];
  const suggestion = brochureDescriptionDefault(tracked ? template : null, message);
  const previewValues: Record<string, string> = {
    'body.1': firstName,
    ...(suggestion !== undefined ? { 'body.2': suggestion } : {}),
    ...values,
  };
  const valueOf = (id: string) => (previewValues[id] ?? '').trim();
  // {{1}} starts as the lead's first name but can be changed (e.g. "Mr Sen"); every slot is editable.
  const extra = fillable;
  const missing = fillable.filter((v) => !valueOf(v.id));
  const hasCover = template?.headerMedia?.format === 'IMAGE';
  const firstImage = files.find((f) => f.isImage);
  const unresolved = master ? missingBrochureFields(heading, message) : '';
  const readyFiles = !!masterCover || !!firstImage;
  const canSend =
    (!tracked || videoCheck.success) &&
    !unresolved &&
    heading.length <= 200 &&
    !!template &&
    (!tracked || (!linkError && !!heading.trim() && readyFiles && !!message.trim())) &&
    missing.length === 0 &&
    (!!master || files.length > 0) &&
    phoneOk &&
    !busy &&
    !!lead;

  function chooseMaster(b: BrochureMaster) {
    const lib = library.data;
    if (!lib || !lead) return;
    const text = personalizeBrochure(b, lead, user);
    setVideos(b.videos ?? []);
    setMaster({ id: b.id, revision: lib.revision, files: b.files, urls: lib.urls });
    setHeading(text.title);
    setMessage(text.description);
    setLinks({ ...lib.links });
    setLinkStatus('');
    setTemplateId('tracked-link');
    setSelected(lib.templateId);
    setValues({});
    setError(null);
    setFiles([]);
    setRequestId(newRequestId());
  }
  const clearMaster = useCallback(() => {
    setVideos([]);
    if (master) {
      setMaster(undefined);
      setHeading('');
      setMessage('');
      setLinks({});
      setSelected('');
      setValues({});
    }
  }, [master]);
  const shown = brochures.filter((t) =>
    brochureTitle(t).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const pick = (t: WhatsappTemplateDto) => {
    setTemplateId(t.id);
    setValues({});
    setError(null);
    setRequestId(newRequestId());
  };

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
      quality: 1,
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
    if (!canSend || !template || !lead) return;
    const to = normalizePhone(phoneValue);
    if (!to) return;
    setError(null);
    try {
      setStage('Creating brochure…');
      let proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        ...(master && { brochureMaster: { id: master.id, revision: master.revision } }),
        ...(tracked ? { templateKey: TRACKED_BROCHURE_KEY, brochureVideos: videos } : {}),
        title: template && !tracked ? template.name.replace(/[_-]+/g, ' ') : heading.trim(),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(notes ? { notes } : {}),
      });
      let n = 0;
      for (const f of files) {
        n += 1;
        setStage(`Uploading file ${n} of ${files.length}…`);
        const up = await uploadBrochureFile(proposal.id, f);
        const kind = classifyProposalFileKind({ name: f.name, mimeType: f.type });
        const ext = f.isImage ? 'webp' : (extensionOf(f.name) ?? up.format?.toLowerCase());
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
      const cover = hasCover ? proposal.files.find((x) => x.kind === 'IMAGE')?.url : undefined;
      if (tracked && !cover) throw new Error('A cover image is required for WhatsApp.');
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
      setError(
        e instanceof ApiError || e instanceof Error
          ? e.message
          : 'Something went wrong. Please try again.',
      );
    } finally {
      setStage('');
      // The server freezes the brochure before it tries WhatsApp, so refresh even after a failure.
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
  };

  const media = master
    ? master.files.map((f) => ({
        name: f.name,
        uri: master.urls[f.publicId]!,
        image: f.kind === 'IMAGE',
      }))
    : files.map((f) => ({ name: f.name, uri: f.uri, image: f.isImage }));
  const gallery = media.filter((f) => f.image);
  const hasTemplate = !!template || tracked;
  const hasResult = !!result;
  useFocusEffect(
    useCallback(() => {
      if (!hasTemplate || hasResult) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!busy) {
          clearMaster();
          setTemplateId('');
        }
        return true;
      });
      return () => sub.remove();
    }, [hasTemplate, hasResult, busy, clearMaster]),
  );

  const header = (
    <Stack.Screen
      options={{
        headerShown: true,
        title: 'Send brochure on WhatsApp',
        headerShadowVisible: false,
        headerTintColor: colors.primary,
        ...(hasTemplate && !result
          ? {
              headerLeft: () => (
                <AppHeaderBackButton
                  label="Back to brochures"
                  onPress={() => {
                    if (!busy) {
                      clearMaster();
                      setTemplateId('');
                    }
                  }}
                />
              ),
            }
          : {}),
      }}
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
          contentContainerStyle={{
            padding: space[4],
            gap: space[3],
            paddingBottom: insets.bottom + space[8],
          }}
        >
          <Card style={{ gap: space[3], alignItems: 'center' }}>
            <Feather name="check-circle" size={32} color={colors.primary} />
            <Text variant="section">
              {sent ? `Sent to ${formatPhone(res.sentTo)}` : 'Brochure is ready to share'}
            </Text>
            <Text muted style={{ textAlign: 'center' }}>
              {sent
                ? 'The lead is now “Brochure sent”. You will see here when they open it.'
                : 'WhatsApp sending is not set up, so nothing was sent. Share the link yourself.'}
            </Text>
            {!sent ? (
              <>
                <Text variant="caption" selectable style={{ textAlign: 'center' }}>
                  {res.publicUrl}
                </Text>
                <Button
                  title={copied ? 'Link copied' : 'Copy link'}
                  variant="outline"
                  onPress={() =>
                    void Clipboard.setStringAsync(res.publicUrl).then(() => setCopied(true))
                  }
                  fullWidth
                />
                <Button
                  title="Open WhatsApp"
                  variant="outline"
                  onPress={() =>
                    void openLink(res.whatsappUrl).then((ok) => {
                      if (!ok)
                        Alert.alert(
                          'Could not open WhatsApp',
                          'Copy the link and share it manually.',
                        );
                    })
                  }
                  fullWidth
                />
              </>
            ) : null}
            <Button
              title="View brochure"
              onPress={() =>
                router.replace({ pathname: '/proposals/[id]', params: { id: proposalId } } as Href)
              }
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
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: space[4],
            gap: space[4],
            paddingBottom: insets.bottom + space[8],
          }}
        >
          <Text muted>
            {lead
              ? tracked
                ? template && suggestion === undefined
                  ? 'WhatsApp sends one cover photo, the template text and a tracked link. The description appears on the linked page.'
                  : 'WhatsApp sends one cover photo and a tracked link. Check the message preview before sending.'
                : template
                  ? `To ${lead.name}. The preview shows what they will get.`
                  : `Create a brochure or choose an approved template for ${lead.name}.`
              : leadQ.isError
                ? 'Could not load this lead.'
                : ' '}
          </Text>

          {!template && !tracked ? (
            <View style={{ gap: space[3] }}>
              {library.isPending ? <Text muted>Loading saved brochures…</Text> : null}
              {library.isError ? (
                <Button
                  title="Retry saved brochures"
                  variant="outline"
                  onPress={() => void library.refetch()}
                />
              ) : null}
              {library.data?.entries.some((b) => b.active) ? (
                <Text variant="section">Saved brochures</Text>
              ) : null}
              {library.data?.entries
                .filter(
                  (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
                )
                .map((b) => (
                  <Button
                    key={b.id}
                    title={b.title}
                    variant="outline"
                    disabled={!lead}
                    onPress={() => chooseMaster(b)}
                  />
                ))}
              <Button
                title="Create brochure"
                onPress={() => {
                  setError(null);
                  setTemplateId('tracked-link');
                  setSelected('');
                  setValues({});
                  setRequestId(newRequestId());
                }}
              />
              <View style={styles.searchBox}>
                <Feather name="search" size={16} color={colors.mutedForeground} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search brochures…"
                  placeholderTextColor={colors.placeholder}
                  returnKeyType="search"
                  autoCorrect={false}
                  style={styles.searchInput}
                  accessibilityLabel="Search brochures"
                />
                {query.length > 0 ? (
                  <PressableScale
                    onPress={() => setQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={8}
                  >
                    <Feather name="x" size={16} color={colors.mutedForeground} />
                  </PressableScale>
                ) : null}
              </View>

              {templatesQ.isPending ? (
                <View style={{ gap: space[3] }}>
                  <Skeleton height={180} />
                  <Skeleton height={180} />
                </View>
              ) : templatesQ.isError ? (
                <Card style={{ gap: space[2] }}>
                  <Text accessibilityRole="alert">
                    {templatesQ.error instanceof ApiError && templatesQ.error.status === 403
                      ? 'Your account cannot send WhatsApp templates. Ask an admin for WhatsApp access.'
                      : 'Brochures could not be loaded. Check the WhatsApp connection.'}
                  </Text>
                  <Button
                    title="Retry"
                    variant="outline"
                    onPress={() => void templatesQ.refetch()}
                  />
                </Card>
              ) : brochures.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Feather name="book-open" size={24} color={colors.mutedForeground} />
                  <Text variant="label" style={{ textAlign: 'center' }}>
                    No brochure templates yet
                  </Text>
                  <Text variant="caption" muted style={{ textAlign: 'center' }}>
                    In WA AGENT, create and get approved a template whose name starts with
                    “brochure_”.
                  </Text>
                </View>
              ) : shown.length === 0 ? (
                <Text muted>No brochure matches “{query}”.</Text>
              ) : (
                <View style={{ gap: space[3] }}>
                  {shown.map((t) => (
                    <Card key={t.id} style={{ gap: space[3] }}>
                      <TemplatePreview template={t} values={{ 'body.1': firstName }} />
                      <Text variant="label" style={styles.brochureTitle}>
                        {brochureTitle(t)}
                      </Text>
                      <Button title="Select" onPress={() => pick(t)} fullWidth />
                    </Card>
                  ))}
                </View>
              )}

              <Button
                title="Send a quotation instead"
                variant="ghost"
                disabled={busy}
                onPress={() =>
                  router.replace({
                    pathname: '/proposals/new',
                    params: { leadId },
                  } as unknown as Href)
                }
                fullWidth
              />
            </View>
          ) : (
            <View style={{ gap: space[4] }}>
              <View style={{ gap: space[3] }}>
                <View style={styles.selectedHead}>
                  <Text variant="section" style={[styles.brochureTitle, { flex: 1 }]}>
                    1 · {tracked || !template ? 'Create brochure' : brochureTitle(template)}
                  </Text>
                  <PressableScale
                    disabled={busy}
                    onPress={() => {
                      clearMaster();
                      setTemplateId('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Change brochure"
                    hitSlop={8}
                    style={styles.changeBtn}
                  >
                    <Feather name="arrow-left" size={14} color={colors.primary} />
                    <Text variant="caption" color={colors.primary}>
                      Change
                    </Text>
                  </PressableScale>
                </View>

                {tracked && (
                  <>
                    <Text variant="label">WhatsApp image and link template</Text>
                    {eligible.map((t) => (
                      <Button
                        key={t.id}
                        title={`${template?.id === t.id ? '✓ ' : ''}${t.name} · ${t.language}`}
                        variant="outline"
                        disabled={busy}
                        onPress={() => {
                          setSelected(t.id);
                          setValues({});
                        }}
                      />
                    ))}
                    {selected && !template && !templatesQ.isPending ? (
                      <Text muted>
                        Saved template unavailable. Choose another approved template.
                      </Text>
                    ) : null}
                    {!eligible.length && (
                      <Text muted>
                        {templatesQ.isPending
                          ? 'Loading templates…'
                          : 'No compatible template available. Check WhatsApp access and the approved image template’s CRM link button.'}
                      </Text>
                    )}
                    {!readyFiles && (
                      <Text variant="caption" muted>
                        Add a photo for the WhatsApp cover.
                      </Text>
                    )}
                  </>
                )}
                {tracked && (
                  <TextInput
                    value={heading}
                    onChangeText={setHeading}
                    editable={!busy}
                    maxLength={200}
                    placeholder="Brochure title, e.g. Modular Kitchen"
                    placeholderTextColor={colors.placeholder}
                    style={styles.input}
                    accessibilityLabel="Brochure title"
                  />
                )}
                {extra.map((v) => {
                  const label =
                    v.id === 'body.1'
                      ? 'Name in the message'
                      : v.id === 'body.2' && suggestion !== undefined
                        ? 'WhatsApp description'
                        : slotLabel(v.id, template?.name ?? '');
                  return (
                    <View key={v.id} style={{ gap: space[1] }}>
                      <Text variant="caption" muted>
                        {label}
                      </Text>
                      <TextInput
                        value={previewValues[v.id] ?? ''}
                        onChangeText={(t) => setValues((s) => ({ ...s, [v.id]: t }))}
                        editable={!busy}
                        style={styles.input}
                        accessibilityLabel={label}
                      />
                    </View>
                  );
                })}
              </View>

              <View style={{ gap: space[2] }}>
                {master ? (
                  <View style={{ gap: space[2] }}>
                    <Text variant="section">2 · Saved brochure files</Text>
                    {master.files.map((f) => (
                      <PressableScale
                        key={f.publicId}
                        onPress={() => void openLink(master.urls[f.publicId]!)}
                      >
                        <Text color={colors.primary}>{f.name}</Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : (
                  <>
                    <Text variant="section">2 · Add photos or a PDF</Text>
                    <View style={{ flexDirection: 'row', gap: space[3] }}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="Photos"
                          variant="outline"
                          disabled={busy || files.length >= MAX_FILES}
                          onPress={() => void pickPhotos()}
                          fullWidth
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="PDF"
                          variant="outline"
                          disabled={busy || files.length >= MAX_FILES}
                          onPress={() => void pickPdf()}
                          fullWidth
                        />
                      </View>
                    </View>
                    <Text variant="caption" muted>
                      Photos saved as WebP · PDF · up to 10 MB each · up to {MAX_FILES} files.
                      {hasCover ? ' The first photo replaces the cover image.' : ''}
                    </Text>

                    {files.length > 0 ? (
                      <View style={styles.thumbGrid}>
                        {files.map((f) => (
                          <View key={f.key} style={styles.thumbCard}>
                            {f.isImage ? (
                              <Image
                                source={{ uri: f.uri }}
                                contentFit="cover"
                                style={styles.thumbImage}
                              />
                            ) : (
                              <View style={styles.pdfThumb}>
                                <Feather
                                  name="file-text"
                                  size={20}
                                  color={colors.mutedForeground}
                                />
                                <Text
                                  variant="caption"
                                  muted
                                  numberOfLines={1}
                                  style={styles.pdfLabel}
                                >
                                  {f.name}
                                </Text>
                              </View>
                            )}
                            {f === firstImage && hasCover ? (
                              <View style={styles.coverBadge}>
                                <Text style={styles.coverBadgeText}>Cover</Text>
                              </View>
                            ) : null}
                            <PressableScale
                              onPress={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}
                              disabled={busy}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${f.name}`}
                              hitSlop={6}
                              style={styles.removeThumb}
                            >
                              <Feather name="x" size={12} color={colors.primaryForeground} />
                            </PressableScale>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </>
                )}
                {unresolved ? (
                  <Text color={colors.destructive}>
                    Replace these fields in the title or description: {unresolved}
                  </Text>
                ) : null}
                {tracked && <Text variant="label">Description (required)</Text>}
                <TextInput
                  value={message}
                  onChangeText={setMessage}
                  editable={!busy}
                  multiline
                  maxLength={suggestion !== undefined ? 1000 : 2000}
                  placeholder={
                    tracked
                      ? 'Describe this brochure'
                      : 'Add text and paste https:// links to YouTube, your website or social pages'
                  }
                  placeholderTextColor={colors.placeholder}
                  style={[
                    styles.input,
                    { height: 88, paddingTop: space[2], textAlignVertical: 'top' },
                  ]}
                  accessibilityLabel="Message for the page"
                />
                {tracked && (
                  <View style={{ gap: space[2] }}>
                    <Text variant="label">YouTube videos</Text>
                    {videos.map((v, i) => (
                      <View key={i} style={{ gap: space[1] }}>
                        <TextInput
                          style={styles.input}
                          accessibilityLabel={'Video ' + (i + 1) + ' label'}
                          editable={!busy}
                          placeholder="Button label"
                          value={v.label}
                          onChangeText={(label) =>
                            setVideos((prev) =>
                              prev.map((item, j) => (j === i ? { ...item, label } : item)),
                            )
                          }
                        />
                        <TextInput
                          style={styles.input}
                          accessibilityLabel={'Video ' + (i + 1) + ' URL'}
                          editable={!busy}
                          autoCorrect={false}
                          autoCapitalize="none"
                          keyboardType="url"
                          placeholder="YouTube or Shorts URL"
                          value={v.url}
                          onChangeText={(url) =>
                            setVideos((prev) =>
                              prev.map((item, j) => (j === i ? { ...item, url } : item)),
                            )
                          }
                        />
                        <Button
                          title="Remove video"
                          variant="outline"
                          disabled={busy}
                          onPress={() => setVideos((prev) => prev.filter((_, j) => i !== j))}
                        />
                      </View>
                    ))}
                    <Button
                      title="Add video"
                      variant="outline"
                      disabled={busy || videos.length >= 12}
                      onPress={() => setVideos((prev) => [...prev, { label: '', url: '' }])}
                    />
                    {!videoCheck.success && (
                      <Text color={colors.destructive}>{videoCheck.error.issues[0]?.message}</Text>
                    )}
                    <Text variant="label">Website and social links (optional)</Text>
                    {brochureLinkFields.map((field) => (
                      <View key={field} style={{ gap: space[1] }}>
                        <Text variant="caption" muted>
                          {field}
                        </Text>
                        <TextInput
                          accessibilityLabel={field}
                          keyboardType="url"
                          autoCapitalize="none"
                          autoCorrect={false}
                          editable={!busy}
                          placeholder="https://"
                          placeholderTextColor={colors.placeholder}
                          style={styles.input}
                          value={links[field] ?? ''}
                          onChangeText={(value) => {
                            setLinks({ ...links, [field]: value });
                            setLinkStatus('');
                          }}
                        />
                      </View>
                    ))}
                    <Button
                      title={
                        Object.keys(saved).length || linkError ? 'Save links' : 'Clear saved links'
                      }
                      variant="outline"
                      disabled={busy || !!linkError}
                      onPress={() => void reuseLinks(true)}
                    />
                    <Button
                      title="Use saved links"
                      variant="outline"
                      disabled={busy}
                      onPress={() => void reuseLinks(false)}
                    />
                    <Text
                      variant="caption"
                      color={linkError ? colors.destructive : colors.mutedForeground}
                    >
                      {linkError || linkStatus || 'Saved for your account on this device only.'}
                    </Text>
                  </View>
                )}
              </View>

              <View style={{ gap: space[2] }}>
                <Text variant="section">3 · Send to</Text>
                <PhoneField
                  value={phoneValue}
                  onChangeText={setPhone}
                  accessibilityLabel="WhatsApp number"
                />
                {!phoneOk ? (
                  <Text variant="caption" color={colors.destructive}>
                    Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977)
                  </Text>
                ) : null}
              </View>

              <View style={{ gap: space[2] }}>
                {tracked && (
                  <>
                    <Button
                      title="Preview brochure"
                      variant="outline"
                      onPress={() => setShowPreview(true)}
                    />
                    <Modal
                      visible={showPreview}
                      animationType="slide"
                      presentationStyle="pageSheet"
                      onRequestClose={() => setShowPreview(false)}
                    >
                      <View style={{ flex: 1, backgroundColor: colors.card, paddingTop: space[4] }}>
                        <Button
                          title="Close preview"
                          variant="outline"
                          onPress={() => setShowPreview(false)}
                        />
                        {showPreview && (
                          <ScrollView
                            contentContainerStyle={{
                              gap: space[3],
                              padding: space[4],
                              paddingBottom: 60,
                            }}
                          >
                            <Text style={{ textAlign: 'center' }}>For {firstName}</Text>
                            {gallery[0] && (
                              <Image
                                cachePolicy="memory"
                                source={{ uri: gallery[0].uri }}
                                style={{ width: '100%', aspectRatio: 4 / 3 }}
                                contentFit="contain"
                              />
                            )}
                            <Text variant="section">{heading}</Text>
                            <Text>{message}</Text>
                            {Object.entries(saved).map(([name, url]) => (
                              <Button key={name} title={name} onPress={() => void openLink(url)} />
                            ))}
                            {media
                              .filter((f) => !f.image)
                              .map((f, i) => (
                                <Button
                                  key={i}
                                  title={f.name}
                                  onPress={() => void openLink(f.uri)}
                                />
                              ))}
                            {videoCheck.success &&
                              videoCheck.data.map((v, i) => (
                                <Button
                                  key={i}
                                  title={v.label}
                                  onPress={() => void openLink(v.url)}
                                />
                              ))}
                            {gallery.slice(1).map((f, i) => (
                              <Image
                                key={i}
                                cachePolicy="memory"
                                source={{ uri: f.uri }}
                                style={{ width: '100%', aspectRatio: 4 / 3 }}
                                contentFit="contain"
                              />
                            ))}
                            <Text variant="caption" muted>
                              Shared by
                            </Text>
                            <Text variant="label">{user?.name}</Text>
                            <Text>
                              {library.data?.company?.name} {library.data?.company?.phone}
                            </Text>
                          </ScrollView>
                        )}
                      </View>
                    </Modal>
                  </>
                )}
                {template ? (
                  <>
                    <Text variant="caption" muted>
                      Live preview
                    </Text>
                    <TemplatePreview
                      template={template}
                      values={previewValues}
                      headerImageUrl={hasCover ? (masterCover ?? firstImage?.uri) : null}
                    />
                  </>
                ) : (
                  <>
                    <Text variant="section">
                      {heading || 'Brochure'} for {firstName}
                    </Text>
                    <Text>{notes}</Text>
                  </>
                )}
                {hasCover && !readyFiles ? (
                  <Text variant="caption" muted>
                    Your first photo replaces the cover image.
                  </Text>
                ) : null}
              </View>

              {error ? (
                <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
              {!master && files.length === 0 ? (
                <Text variant="caption" muted>
                  Add at least one photo or PDF.
                </Text>
              ) : null}
              <Button
                title={busy ? stage || 'Sending…' : tracked ? 'Send on WhatsApp' : 'Send brochure'}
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
                  router.replace({
                    pathname: '/proposals/new',
                    params: { leadId },
                  } as unknown as Href)
                }
                fullWidth
              />
            </View>
          )}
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
  searchBox: {
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: font.regular,
    fontSize: 15,
    color: colors.foreground,
  },
  emptyCard: {
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
    paddingVertical: space[8],
    borderRadius: radius.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder,
  },
  brochureTitle: {
    textTransform: 'capitalize',
  },
  selectedHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  changeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: space[1],
  },
  thumbGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
  },
  thumbCard: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
    backgroundColor: colors.pageSoft,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  pdfThumb: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  pdfLabel: {
    fontSize: 10,
    lineHeight: 12,
  },
  coverBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    backgroundColor: colors.primary,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderTopRightRadius: radius.sm,
  },
  coverBadgeText: {
    fontFamily: font.semibold,
    fontSize: 10,
    lineHeight: 13,
    color: colors.primaryForeground,
  },
  removeThumb: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: radius.full,
    backgroundColor: whatsappPreview.overlayClose,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
