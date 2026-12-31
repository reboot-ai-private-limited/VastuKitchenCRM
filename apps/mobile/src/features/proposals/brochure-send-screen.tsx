import {
  brochureWhatsappUrl,
  brochureVideosSchema,
  personalizeBrochure,
  missingBrochureFields,
  type BrochureLibraryView,
  type BrochureMaster,
  TRACKED_BROCHURE_KEY,
  brochureDescriptionDefault,
  brochureTemplateIssue,
  brochureMessageSlots,
  brochureTemplateSelection,
  brochureLinkFields,
  prepareBrochureLinks,
  readBrochureLinks,
  type BrochureLinks,
  type SendProposalResponseDto,
  type ProposalDto,
  type SendProposalWhatsappResponseDto,
} from '@vastu/contracts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSession } from '@/lib/auth/session';
import { useCallback, useState } from 'react';
import { Alert, Modal, BackHandler, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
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
import { Text } from '@/components/ui/text';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { colors, font, hit, radius, space, whatsappPreview } from '@/constants/theme';
import { ApiError, request } from '@/lib/api/client';
import { getLead } from '@/lib/api/endpoints/leads';
import { sendProposal, sendProposalWhatsapp } from '@/lib/api/endpoints/proposals';
import { formatPhone } from '@/lib/format';
import { normalizePhone, openLink } from '@/lib/phone';
import { newRequestId } from '@/lib/request-id';
import { slotLabel } from '@/lib/whatsapp-template';
import { useCreateProposal, useWhatsappTemplates } from './use-proposals';

export function BrochureSendScreen() {
  return (
    <SectionGate section="proposals">
      <BrochureSend />
    </SectionGate>
  );
}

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
  const [pickerAction, setPickerAction] = useState<'edit' | 'preview' | 'send'>('edit');
  const [showPreview, setShowPreview] = useState(false);
  const [videos, setVideos] = useState<NonNullable<BrochureMaster['videos']>>([]);
  const videoCheck = brochureVideosSchema.safeParse(videos);
  const [master, setMaster] = useState<{
    id: string;
    revision: number;
    files: BrochureMaster['files'];
    urls: BrochureLibraryView['urls'];
  }>();
  const [values, setValues] = useState<Record<string, string>>({});

  const tracked = !!master;
  const [selected, setSelected] = useState('');
  const coverFile = master?.files.find((f) => f.kind === 'IMAGE');
  const masterCover = coverFile && master?.urls[coverFile.publicId];
  const { eligible, selected: approved } = brochureTemplateSelection(
    templatesQ.data ?? [],
    selected,
  );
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
    res: SendProposalWhatsappResponseDto | (SendProposalResponseDto & { delivery: 'manual' });
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = stage !== '';

  const lead = leadQ.data;
  const firstName = lead ? (lead.name.split(/\s+/)[0] ?? lead.name) : '';
  const phoneValue = phone ?? lead?.phone ?? '';
  const phoneOk = normalizePhone(phoneValue) !== null;

  const template = tracked ? (approved ?? null) : null;
  const slots = brochureMessageSlots(template);
  const fillable = slots.filter((v) => !v.id.startsWith('button.'));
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

  const unresolved = master ? missingBrochureFields(heading, message) : '';
  const readyFiles = !!masterCover;
  const canShare =
    videoCheck.success &&
    !unresolved &&
    heading.length <= 200 &&
    !linkError &&
    !!heading.trim() &&
    readyFiles &&
    !!message.trim() &&
    !!master &&
    phoneOk &&
    !busy &&
    !!lead;

  const canSend = canShare && !!template && missing.length === 0;

  function chooseMaster(b: BrochureMaster, action: typeof pickerAction) {
    const lib = library.data;
    if (!lib || !lead) return;
    const text = personalizeBrochure(b, lead, user);
    setPickerAction(action);
    setShowPreview(action === 'preview');
    setVideos(b.videos ?? []);
    setMaster({ id: b.id, revision: lib.revision, files: b.files, urls: lib.urls });
    setHeading(text.title);
    setMessage(text.description);
    setLinks({ ...lib.links });
    setLinkStatus('');
    setSelected(lib.templateId);
    setValues({});
    setError(null);

    setRequestId(newRequestId());
  }
  function closePreview() {
    setShowPreview(false);
    if (pickerAction === 'preview') clearMaster();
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

  const send = async (manual = false) => {
    if (!canShare || !master || !lead || (!manual && !canSend)) return;
    const to = normalizePhone(phoneValue);
    if (!to) return;
    setError(null);
    try {
      setStage('Preparing brochure…');
      const proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        brochureMaster: { id: master.id, revision: master.revision },
        templateKey: TRACKED_BROCHURE_KEY,
        brochureVideos: videos,
        title: heading.trim(),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(notes ? { notes } : {}),
      });

      if (manual) {
        const res = await sendProposal(proposal.id);
        const whatsappUrl = brochureWhatsappUrl(
          to,
          lead.name,
          heading.trim(),
          res.publicUrl,
          user?.name,
        );
        setResult({ proposalId: proposal.id, res: { ...res, whatsappUrl, delivery: 'manual' } });
        if (!(await openLink(whatsappUrl)))
          Alert.alert('Could not open WhatsApp', 'Copy the link to share it manually.');
        return;
      }
      if (!template) return;
      const variables: Record<string, string> = {};
      for (const v of slots) {
        variables[v.id] = v.id.startsWith('button.') ? '' : valueOf(v.id);
      }
      // Only a template with an image header has a cover; the first photo fills it.
      const cover = hasCover ? proposal.files.find((x) => x.kind === 'IMAGE')?.url : undefined;
      if (!cover) throw new Error('A cover image is required for WhatsApp.');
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
    : [];
  const gallery = media.filter((f) => f.image);
  const hasTemplate = !!template || tracked;
  const hasResult = !!result;
  useFocusEffect(
    useCallback(() => {
      if (!hasTemplate || hasResult) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!busy) {
          clearMaster();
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
              {sent
                ? `Submitted to WhatsApp for ${formatPhone(res.sentTo)}`
                : 'Brochure is ready to share'}
            </Text>
            <Text muted style={{ textAlign: 'center' }}>
              {sent
                ? 'Delivery is unconfirmed. You can check when the customer opens the link.'
                : res.delivery === 'manual'
                  ? 'Press Send in WhatsApp to finish.'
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
                  ? 'The API sends the cover and template. Send on WhatsApp opens a prefilled message with the tracked link.'
                  : 'Use the API for a cover and template, or open WhatsApp to send the tracked link yourself.'
                : template
                  ? `To ${lead.name}. The preview shows what they will get.`
                  : `Choose a saved brochure for ${lead.name}.`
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
              {library.data?.entries.some((b) => b.active) ? (
                <Text variant="section">Saved brochures</Text>
              ) : null}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  columnGap: '2%',
                  rowGap: space[2],
                }}
              >
                {library.data?.entries
                  .filter(
                    (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
                  )
                  .map((b) => {
                    const lib = library.data;
                    if (!lib || !lead) return null;
                    const text = personalizeBrochure(b, lead, user);
                    const cover = b.files.find((file) => file.kind === 'IMAGE');
                    const uri = cover && lib.urls[cover.publicId];
                    return (
                      <View
                        key={b.id}
                        style={{
                          width: '49%',
                          borderWidth: 1,
                          borderColor: colors.cardBorder,
                          borderRadius: radius.lg,
                          padding: space[2],
                          gap: space[2],
                        }}
                      >
                        <View
                          style={{
                            backgroundColor: '#e5ddd5',
                            padding: space[2],
                            gap: space[2],
                            borderRadius: radius.md,
                          }}
                        >
                          <View
                            style={{
                              backgroundColor: colors.card,
                              padding: space[1],
                              borderRadius: radius.md,
                              gap: space[1],
                            }}
                          >
                            {uri && (
                              <Image
                                source={{ uri }}
                                style={{
                                  width: '100%',
                                  aspectRatio: 16 / 9,
                                  borderRadius: radius.md,
                                }}
                                contentFit="cover"
                              />
                            )}
                            <Text variant="caption" numberOfLines={4}>
                              {text.description}
                            </Text>
                          </View>
                        </View>
                        <Text variant="label" numberOfLines={2}>
                          {text.title}
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                          <Button
                            size="sm"
                            title="Edit"
                            variant="outline"
                            onPress={() => chooseMaster(b, 'edit')}
                          />
                          <Button
                            size="sm"
                            title="Preview"
                            variant="outline"
                            onPress={() => chooseMaster(b, 'preview')}
                          />
                        </View>
                        <Button
                          size="sm"
                          title="Send"
                          fullWidth
                          onPress={() => chooseMaster(b, 'send')}
                        />
                      </View>
                    );
                  })}
              </View>
              {library.data &&
              !library.data.entries.some(
                (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
              ) ? (
                <Text muted>
                  {library.data.entries.some((b) => b.active)
                    ? 'No matching brochures.'
                    : 'No active brochures. Add one in Brochure Master.'}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: space[4] }}>
              {pickerAction === 'edit' ? (
                <>
                  <View style={{ gap: space[3] }}>
                    <View style={styles.selectedHead}>
                      <Text variant="section" style={[styles.brochureTitle, { flex: 1 }]}>
                        1 · Personalize brochure
                      </Text>
                      <PressableScale
                        disabled={busy}
                        onPress={() => {
                          clearMaster();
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
                              : templatesQ.isError
                                ? 'Could not load WhatsApp templates.'
                                : brochureTemplateIssue(templatesQ.data ?? [])}
                          </Text>
                        )}
                        {!eligible.length && !templatesQ.isPending && (
                          <Button
                            title="Refresh templates"
                            variant="outline"
                            disabled={templatesQ.isFetching}
                            onPress={() => void templatesQ.refetch()}
                          />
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
                        <View style={styles.thumbGrid}>
                          {master.files.map((f) => (
                            <PressableScale
                              key={f.publicId}
                              accessibilityRole="link"
                              accessibilityLabel={f.name}
                              style={{ width: '31%', gap: space[1] }}
                              onPress={() => void openLink(master.urls[f.publicId]!)}
                            >
                              <View style={styles.thumbCard}>
                                {f.kind === 'IMAGE' ? (
                                  <Image
                                    source={{ uri: master.urls[f.publicId] }}
                                    cachePolicy="memory"
                                    contentFit="cover"
                                    style={styles.thumbImage}
                                  />
                                ) : (
                                  <View style={styles.pdfThumb}>
                                    <Text variant="caption">
                                      {f.kind === 'VIDEO' ? 'Video' : 'PDF'}
                                    </Text>
                                  </View>
                                )}
                                {f === coverFile && (
                                  <View style={styles.coverBadge}>
                                    <Text style={styles.coverBadgeText}>Cover</Text>
                                  </View>
                                )}
                              </View>
                              <Text variant="caption" numberOfLines={2}>
                                {f.name}
                              </Text>
                            </PressableScale>
                          ))}
                        </View>
                      </View>
                    ) : null}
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
                        <Text variant="label">Video links</Text>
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
                              placeholder="YouTube or Google Drive file URL"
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
                          <Text color={colors.destructive}>
                            {videoCheck.error.issues[0]?.message}
                          </Text>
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
                            Object.keys(saved).length || linkError
                              ? 'Save links'
                              : 'Clear saved links'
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
                </>
              ) : (
                <View style={{ gap: space[2] }}>
                  <Text variant="section">{heading}</Text>
                  <Button
                    title="Change brochure"
                    variant="ghost"
                    disabled={busy}
                    onPress={clearMaster}
                  />
                  <Button
                    title="Edit"
                    variant="outline"
                    disabled={busy}
                    onPress={() => setPickerAction('edit')}
                  />
                  {(!template || missing.length > 0 || unresolved || linkError) && (
                    <Text muted>
                      {linkError ||
                        (missing.length || unresolved
                          ? 'Use Edit to complete the missing fields.'
                          : 'Use Edit to select an approved template for WA API.')}
                    </Text>
                  )}
                </View>
              )}

              <View style={{ gap: space[2] }}>
                <Text variant="section">Send to</Text>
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
                      onRequestClose={closePreview}
                    >
                      <View style={{ flex: 1, backgroundColor: colors.card, paddingTop: space[4] }}>
                        <Button title="Close preview" variant="outline" onPress={closePreview} />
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
                              {library.data?.company?.name}{' '}
                              {user?.phone || library.data?.company?.phone}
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
                      headerImageUrl={hasCover ? masterCover : null}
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

              <Button
                title={busy ? stage || 'Sending…' : 'Send via WA API'}
                size="lg"
                loading={busy}
                disabled={!canSend}
                onPress={() => void send()}
                fullWidth
              />
              <Button
                title="Send on WhatsApp"
                variant="outline"
                disabled={!canShare}
                onPress={() => void send(true)}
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
    width: '100%',
    aspectRatio: 4 / 3,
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
