import { QueryRefreshNotice, QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ProposalDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PhoneField } from '@/components/ui/phone-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Reveal } from '@/components/ui/reveal';
import { SectionGate } from '@/components/ui/section-gate';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import {uploadBrochureFile} from './brochure-upload';
import { signProposalFileUpload } from '@/lib/api/endpoints/proposals';
import { imageProblem, postToTicket, type PickedImage } from '@/lib/api/upload';
import { useSession } from '@/lib/auth/session';
import { formatDate, formatINR, formatPhone, timeAgo } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { normalizePhone, openLink } from '@/lib/phone';
import { newRequestId } from '@/lib/request-id';
import {
  classifyProposalFileKind,
  extensionOf,
  niceProposalFileName,
  resourceTypeForProposalFile,
  validateProposalDocument,
} from './proposal-file-helpers';
import {
  brochureTitle,
  fillableSlots,
  isBrochureTemplate,
  isQuotationTemplate,
  slotLabel,
  templateFormState,
  templatePayload,
} from '@/lib/whatsapp-template';
import { ProposalPreview } from './proposal-preview';
import {
  useAddProposalFile,
  useDeleteProposal,
  useDuplicateProposal,
  useProposalDetail,
  useRemoveProposalFile,
  useSendProposal,
  useSendProposalWhatsapp,
  useWhatsappTemplates,
} from './use-proposals';

export function ProposalDetailScreen() {
  return (
    <SectionGate section="proposals">
      <ProposalDetail />
    </SectionGate>
  );
}

function ProposalDetail() {
  const { id, send: sendParam } = useLocalSearchParams<{ id: string; send?: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useSession();
  const q = useProposalDetail(id);
  const send = useSendProposal(id);
  const sendWa = useSendProposalWhatsapp(id);
  const duplicate = useDuplicateProposal(id);
  const delMut = useDeleteProposal();
  const addFile = useAddProposalFile(id);
  const removeFile = useRemoveProposalFile(id);
  const p = q.data;

  const [previewOpen, setPreviewOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [requestId, setRequestId] = useState('');
  const [waNote, setWaNote] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [tplValues, setTplValues] = useState<Record<string, string>>({});
  const [headerLink, setHeaderLink] = useState('');
  const [manualResult, setManualResult] = useState<{ publicUrl: string; whatsappUrl?: string; delivery: 'sent' | 'not_configured' | 'manual'; sentTo?: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [attachingPhoto, setAttachingPhoto] = useState(false);
  const [attachingDoc, setAttachingDoc] = useState(false);
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const autoOpenedSend = useRef(false);
  const phoneOk = normalizePhone(phone) !== null;
  const templatesQ = useWhatsappTemplates(waOpen);
  // A brochure sends one of its brochure_* templates; a quotation built from items can attach its PDF.
  const hasQuotation = !!p && p.kind === 'FILES' && p.items.length > 0;
  const templateChoices = (templatesQ.data ?? []).filter(
    p?.kind === 'BROCHURE' ? isBrochureTemplate : hasQuotation ? isQuotationTemplate : () => false,
  );
  const template = templateChoices.find((t) => t.id === templateId) ?? null;
  const firstName = p ? (p.customer.name.split(/\s+/)[0] ?? p.customer.name) : '';
  const tplValue = (id: string) => tplValues[id] ?? (id === 'body.1' ? firstName : '');
  const brochureCover =
    p?.kind === 'BROCHURE' && template?.headerMedia?.format === 'IMAGE'
      ? (p.files.find((f) => f.kind === 'IMAGE')?.url ?? '')
      : '';
  const effectiveHeaderLink = headerLink.trim() || brochureCover;
  const tplResolvedValues = template
    ? Object.fromEntries(fillableSlots(template).map((v) => [v.id, tplValue(v.id)]))
    : {};
  const tplState = templateFormState(template, tplResolvedValues, effectiveHeaderLink);

  const canDelete =
    !!p && (user?.role === 'ADMIN' || (p.status === 'DRAFT' && p.createdBy?.id === user?.id));

  const openWaSheet = () => {
    if (!p) return;
    setPhone(p.customer.phone);
    setRequestId(newRequestId());
    setWaNote(null);
    setManualResult(null);
    setTemplateId('');
    setTplValues({});
    setHeaderLink('');
    setCopiedLink(false);
    sendWa.reset();
    send.reset();
    setWaOpen(true);
  };

  useEffect(() => {
    if (sendParam !== '1') {
      autoOpenedSend.current = false;
      return;
    }
    if (p && !nothingToSend(p) && !autoOpenedSend.current) {
      autoOpenedSend.current = true;
      setPhone(p.customer.phone);
      setRequestId(newRequestId());
      setManualResult(null);
      setWaOpen(true);
    }
  }, [sendParam, p]);

  const confirmWa = () => {
    const normalized = normalizePhone(phone);
    if (!normalized) return;
    // Only send `phone` when it differs from the lead's number (the API never changes the lead's number).
    const same = normalized === normalizePhone(p?.customer.phone ?? '');
    sendWa.mutate(
      {
        requestId,
        ...(same ? {} : { phone: normalized }),
        ...(template
          ? {
              template: templatePayload(
                template,
                tplResolvedValues,
                firstName,
                effectiveHeaderLink,
              ),
              ...(hasQuotation ? { attachPdf: true } : {}),
            }
          : {}),
      },
      {
        onSuccess: (res) => {
          setManualResult({ publicUrl: res.publicUrl, whatsappUrl: res.whatsappUrl, delivery: res.delivery, sentTo: res.sentTo });
        },
      },
    );
  };

  const shareMyselfFromWa = () => {
    if (!p) return;
    send.mutate(undefined, {
      onSuccess: (res) => {
        setManualResult({
          publicUrl: res.publicUrl,
          whatsappUrl: res.whatsappUrl,
          delivery: 'manual',
        });
      },
    });
  };

  const confirmDelete = () => {
    if (!p) return;
    Alert.alert(
      `Delete ${p.number}?`,
      p.status === 'SENT'
        ? 'This proposal was already sent. Deleting it will revoke the customer link.'
        : 'This draft will be permanently deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            delMut.mutate(p.id, {
              onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/proposals' as Href)),
              onError: (err) =>
                Alert.alert('Could not delete', err instanceof ApiError ? err.message : 'Try again.'),
            }),
        },
      ],
    );
  };

  const copyPublicUrl = (url: string) => {
    void Clipboard.setStringAsync(url).then(() => {
      softTick();
      setCopiedLink(true);
      setWaNote('Proposal link copied');
    });
  };

  const shareLink = (url: string, title: string, number: string) =>
    void Share.share({ message: `${title} (${number}): ${url}`, url });

  const handleShareLink = () => {
    if (!p) return;
    if (p.publicUrl) {
      shareLink(p.publicUrl, p.title, p.number);
      return;
    }
    // A draft has no link yet: sharing sends it, which freezes it. Ask first.
    send.reset();
    setShareConfirmOpen(true);
  };

  const confirmShare = () => {
    send.mutate(undefined, {
      onSuccess: (res) => {
        setShareConfirmOpen(false);
        shareLink(res.publicUrl, res.proposal.title, res.proposal.number);
      },
    });
  };

  const attachPhoto = async () => {
    if (!p || attachingPhoto) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setFileError('Allow photo access in Settings to attach photos.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      exif: false,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const image: PickedImage = {
      uri: asset.uri,
      name: asset.fileName ?? `photo-${Date.now()}.jpg`,
      type: asset.mimeType ?? 'image/jpeg',
      size: asset.fileSize,
    };
    const bad = imageProblem(image);
    if (bad) {
      setFileError(bad);
      return;
    }
    setFileError(null);
    setAttachingPhoto(true);
    try {
      const uploaded = p.kind==='BROCHURE'
        ? await uploadBrochureFile(p.id,{...image,isImage:true})
        : await postToTicket(await signProposalFileUpload(p.id),image,()=>undefined);
      await addFile.mutateAsync({
        name: image.name.replace(/\.[^.]+$/, '') || 'Proposal image',
        kind: 'IMAGE',
        publicId: uploaded.public_id,
        ...(p.kind==='BROCHURE'?{format:'webp'}:uploaded.format ? { format: uploaded.format } : {}),
        ...(uploaded.bytes ? { bytes: uploaded.bytes } : {}),
        resourceType: 'image',
      });
    } catch (e) {
      setFileError(e instanceof Error ? e.message : 'Could not attach photo.');
    } finally {
      setAttachingPhoto(false);
    }
  };

  const attachDocument = async () => {
    if (!p || attachingDoc) return;
    const res = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: '*/*',
    });
    if (res.canceled || res.assets.length === 0) return;

    setFileError(null);
    setAttachingDoc(true);
    const problems: string[] = [];
    try {
      for (const asset of res.assets) {
        const bad = validateProposalDocument({ name: asset.name, size: asset.size });
        if (bad) {
          problems.push(bad);
          continue;
        }
        try {
          const kind = classifyProposalFileKind({name:asset.name,mimeType:asset.mimeType});
          const photo=p.kind==='BROCHURE'&&kind==='IMAGE';
          const file={uri:asset.uri,name:asset.name,type:asset.mimeType??'application/octet-stream'};
          const uploaded=photo?await uploadBrochureFile(p.id,{...file,isImage:true}):
            await postToTicket(await signProposalFileUpload(p.id),file,()=>undefined);
          const ext = photo?'webp':extensionOf(asset.name) ?? uploaded.format?.toLowerCase();
          await addFile.mutateAsync({
            name: niceProposalFileName(asset.name, 'Proposal document'),
            kind,
            publicId: uploaded.public_id,
            ...(ext ? { format: ext } : {}),
            ...(uploaded.bytes || asset.size ? { bytes: uploaded.bytes ?? asset.size } : {}),
            resourceType: resourceTypeForProposalFile(kind, uploaded.resource_type),
          });
        } catch (e) {
          problems.push(`${asset.name}: ${e instanceof Error ? e.message : 'Could not attach file.'}`);
        }
      }
      if (problems.length > 0) {
        setFileError(problems.join('\n'));
      }
    } finally {
      setAttachingDoc(false);
    }
  };

  const confirmRemoveFile = (fileId: string, name: string) => {
    Alert.alert(`Remove "${name}"?`, 'Customers will no longer see this file on the proposal link.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          removeFile.mutate(fileId, {
            onError: (err) => setFileError(err instanceof ApiError ? err.message : 'Could not remove file.'),
          }),
      },
    ]);
  };

  const heroAmount = p
    ? p.kind === 'FILES'
      ? p.quotedAmount !== null
        ? formatINR(p.quotedAmount)
        : '—'
      : p.total > 0
        ? formatINR(p.total)
        : '—'
    : null;
  let body;
  if (q.isPending) {
    body = (
      <QueryLoading query={q}><View style={{ gap: space[3] }}>
        <Skeleton height={28} width="65%" />
        <Skeleton height={160} />
      </View></QueryLoading>
    );
  } else if (hasReadError(q) || !p) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    body = (
      <View style={{ gap: space[3], alignItems: 'center', paddingVertical: space[8] }}>
        <Text muted>{notFound ? 'Proposal could not be found.' : 'Could not load proposal.'}</Text>
        {!notFound ? <Button title="Retry" variant="outline" onPress={() => void q.refetch()} /> : null}
      </View>
    );
  } else {
    body = (
      <>
        <Reveal>
          <Text variant="caption" muted>
            {p.number}
          </Text>
          <Text variant="title">{p.title}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[2] }}>
            <Badge label={p.kind === 'FILES' ? 'Proposal' : 'Brochure'} t="neutral" />
            <Badge
              label={p.status === 'DRAFT' ? 'Draft' : p.seenCount > 0 ? `Seen ${p.seenCount}x` : 'Sent'}
              t={p.status === 'DRAFT' ? 'neutral' : p.seenCount > 0 ? 'accent' : 'info'}
            />
            {heroAmount && heroAmount !== '—' ? <Badge label={heroAmount} t="accent" /> : null}
            {p.validUntil ? <Badge label={`Valid till ${formatDate(p.validUntil)}`} t="neutral" /> : null}
          </View>
        </Reveal>

        <Reveal index={3}>
          {p.kind === 'FILES' ? (
            <View style={{ gap: space[3] }}>
            {p.items.length > 0 ? (
              <QuotationCard
                p={p}
                onEdit={() => router.push({ pathname: '/proposals/edit/[id]', params: { id: p.id } } as Href)}
                onPreview={() => setPreviewOpen(true)}
              />
            ) : (
            <Card style={{ gap: space[3] }}>
              <View style={styles.totalLine}>
                <Text variant="section">Quoted amount</Text>
                <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>
                  {p.quotedAmount !== null ? formatINR(p.quotedAmount) : 'Not set'}
                </Text>
              </View>
              <Text variant="caption" muted>Becomes the project’s order value when the lead is won.</Text>
              {p.status === 'DRAFT' ? <Button title="Change amount" variant="outline" onPress={() => router.push({ pathname: '/proposals/edit/[id]', params: { id: p.id } } as Href)} /> : null}
            </Card>
            )}
            <Card style={{ gap: space[3] }}>
              <View style={styles.totalLine}>
                <Text variant="section">{p.items.length > 0 ? 'Attachments' : 'Files'} ({p.files.length})</Text>
              </View>
              <Text variant="caption" muted>The customer sees these files in this order.</Text>
              {p.files.length > 0 ? p.files.map((f) => (
                  <View key={f.id} style={[styles.itemRow, { alignItems: 'center' }]}>
                    <PressableScale
                      onPress={() => void Linking.openURL(f.url).catch(() => undefined)}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${f.name}`}
                      style={{ flex: 1, gap: 2, minHeight: hit, justifyContent: 'center' }}
                    >
                      <Text variant="label" numberOfLines={1} color={colors.primary}>{f.name}</Text>
                      <Text variant="caption" muted>{f.kind}{f.format ? ` · ${f.format.toUpperCase()}` : ''} · Tap to open</Text>
                    </PressableScale>
                    <PressableScale onPress={() => confirmRemoveFile(f.id, f.name)} disabled={removeFile.isPending} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} hitSlop={8} style={{ padding: space[2] }}>
                      <Feather name="trash-2" size={16} color={colors.destructive} />
                    </PressableScale>
                  </View>
                )) : null}
                <PressableScale
                  onPress={() => { setFileError(null); setAddFilesOpen(true); }}
                  disabled={attachingPhoto || attachingDoc}
                  accessibilityRole="button"
                  accessibilityLabel="Add proposal files"
                  style={styles.uploadArea}
                >
                  <Feather name="upload-cloud" size={26} color={colors.primary} />
                  <Text variant="label" color={colors.inkDeep} style={{ textAlign: 'center' }}>{p.files.length ? 'Add more proposal files' : 'Add your proposal files'}</Text>
                  <Text variant="caption" muted style={{ textAlign: 'center' }}>Images, videos, PDFs and documents</Text>
                </PressableScale>
              {fileError ? (
                <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
                  {fileError}
                </Text>
              ) : null}
              {attachingPhoto || attachingDoc ? <Text variant="caption" color={colors.primary} accessibilityRole="alert">Uploading files…</Text> : null}
            </Card>
            </View>
          ) : p.items.length === 0 ? (
            <Card style={{ gap: space[1] }}>
              <Text variant="section">Brochure</Text>
              {p.files.map((file) => (
                <PressableScale key={file.id} accessibilityRole="link"
                  onPress={() => void openLink(file.url)}
                  style={{ minHeight: hit, justifyContent: 'center' }}>
                  <Text color={colors.primary}>{file.name} · {file.kind}</Text>
                </PressableScale>
              ))}
              <Text variant="caption" muted>Use the brochure link to preview the customer’s page.</Text>
            </Card>
          ) : (
            <Card style={{ gap: space[3] }}>
              <Text variant="section">Items</Text>
              {p.items.map((item, idx) => (
                <View key={`${item.title}-${idx}`} style={styles.itemRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label">{item.title}</Text>
                    {item.description ? (
                      <Text variant="caption" muted>
                        {item.description}
                      </Text>
                    ) : null}
                    <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                      {item.quantity} × {formatINR(item.unitPrice)}
                    </Text>
                  </View>
                  <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatINR(item.lineTotal)}
                  </Text>
                </View>
              ))}

              <View style={styles.divider} />

              <View style={styles.totalLine}>
                <Text muted>Subtotal</Text>
                <Text style={{ fontVariant: ['tabular-nums'] }}>{formatINR(p.subtotal)}</Text>
              </View>
              {p.discount > 0 ? (
                <View style={styles.totalLine}>
                  <Text muted>Discount</Text>
                  <Text color={colors.primary} style={{ fontVariant: ['tabular-nums'] }}>
                    − {formatINR(p.discount)}
                  </Text>
                </View>
              ) : null}
              <View style={styles.totalLine}>
                <Text variant="section">Total</Text>
                <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatINR(p.total)}
                </Text>
              </View>
            </Card>
          )}
        </Reveal>

        <Reveal index={1}>
          <View style={{ gap: space[2] }}>
            <Button
              title={p.status === 'DRAFT' ? 'Send via WhatsApp' : 'Send again on WhatsApp'}
              size="lg"
              disabled={nothingToSend(p)}
              onPress={openWaSheet}
              fullWidth
            />
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Share link"
                  variant="outline"
                  disabled={nothingToSend(p)}
                  onPress={handleShareLink}
                  accessibilityHint={p.status === 'DRAFT' ? 'Asks before marking the draft as sent' : undefined}
                  fullWidth
                />
              </View>
              {p.kind !== 'FILES' || p.items.length > 0 ? (
                <View style={{ flex: 1 }}>
                  <Button title="Preview" variant="outline" onPress={() => setPreviewOpen(true)} fullWidth />
                </View>
              ) : null}
            </View>
            {p.publicUrl ? (
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={copiedLink ? 'Link copied' : 'Copy link'}
                    variant="outline"
                    onPress={() => copyPublicUrl(p.publicUrl!)}
                    fullWidth
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Customer view"
                    variant="outline"
                    onPress={() => void Linking.openURL(p.publicUrl!).catch(() => undefined)}
                    fullWidth
                  />
                </View>
              </View>
            ) : null}
            {p.kind === 'FILES' && p.status === 'DRAFT' ? (
              <Button
                title="Edit draft"
                variant="outline"
                onPress={() =>
                  router.push({ pathname: '/proposals/edit/[id]', params: { id: p.id } } as unknown as Href)
                }
                fullWidth
              />
            ) : null}
            {p.kind === 'BROCHURE' ? (
              <Button
                title="Choose another brochure"
                variant="ghost"
                onPress={() => router.push(`/proposals/brochure?leadId=${encodeURIComponent(p.leadId)}` as Href)}
                fullWidth
              />
            ) : (
              <Button
                title="Duplicate as new draft"
                variant="ghost"
                loading={duplicate.isPending}
                onPress={() =>
                  duplicate.mutate(undefined, {
                    onSuccess: (copy) =>
                      router.push({ pathname: '/proposals/[id]', params: { id: copy.id } } as Href),
                  })
                }
                fullWidth
              />
            )}
            {canDelete ? (
              <Button
                title="Delete proposal"
                variant="ghost"
                loading={delMut.isPending}
                onPress={confirmDelete}
                fullWidth
              />
            ) : null}
            {waNote ? (
              <Text variant="caption" color={colors.primary} accessibilityRole="alert">
                {waNote}
              </Text>
            ) : null}
            {duplicate.isError ? (
              <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
                {duplicate.error.message}
              </Text>
            ) : null}
          </View>
        </Reveal>

        <Reveal index={2}>
          <Card style={{ gap: space[3] }}>
            <View>
              <Text variant="caption" muted>
                Customer
              </Text>
              <Text variant="label">{p.customer.name}</Text>
              <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
                {formatPhone(p.customer.phone)}
                {p.customer.city ? `  ·  ${p.customer.city}` : ''}
              </Text>
            </View>
            {p.customer.siteAddress ? (
              <View>
                <Text variant="caption" muted>
                  Site address
                </Text>
                <Text>{p.customer.siteAddress}</Text>
              </View>
            ) : null}
            {p.createdBy ? (
              <View>
                <Text variant="caption" muted>
                  Prepared by
                </Text>
                <Text>{p.createdBy.name}</Text>
              </View>
            ) : null}
            <View style={{ gap: 2 }}>
              <Text variant="caption" muted>
                Customer engagement
              </Text>
              {p.status === 'DRAFT' ? (
                <Text>Not sent yet</Text>
              ) : (
                <>
                  <Text>
                    {p.sentAt ? `Sent ${formatDate(p.sentAt)} (${timeAgo(p.sentAt)})` : 'Sent'}
                  </Text>
                  {p.seenCount > 0 ? (
                    <>
                      <Text>
                        Opened {p.seenCount} time{p.seenCount === 1 ? '' : 's'}
                      </Text>
                      {p.kind === "BROCHURE" && p.activeSeconds != null ? (
                        <Text variant="caption" muted>Estimated active time · {Math.floor(p.activeSeconds / 60)}m {p.activeSeconds % 60}s total</Text>
                      ) : null}
                      {p.firstSeenAt ? (
                        <Text variant="caption" muted>
                          First opened {formatDate(p.firstSeenAt)} ({timeAgo(p.firstSeenAt)})
                        </Text>
                      ) : null}
                      {p.lastSeenAt ? (
                        <Text variant="caption" muted>
                          Last opened {timeAgo(p.lastSeenAt)}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <Text muted>Not opened yet</Text>
                  )}
                </>
              )}
            </View>
            <PressableScale
              onPress={() => router.push({ pathname: '/leads/[id]', params: { id: p.leadId } } as Href)}
              accessibilityLabel="Open lead"
              style={styles.leadLink}
            >
              <Text variant="caption" color={colors.primary}>
                Open lead
              </Text>
              <Feather name="arrow-right" size={14} color={colors.primary} />
            </PressableScale>
          </Card>
        </Reveal>


        {p.whatsappSends.length > 0 ? (
          <Card style={{ gap: space[2] }}>
            <Text variant="section">WhatsApp sends</Text>
            {[...p.whatsappSends].reverse().map((w, i) => (
              <Text key={`${w.at}-${i}`} variant="caption" muted>
                {formatPhone(w.to)} · {timeAgo(w.at)}
                {w.by ? ` · by ${w.by.name}` : ''}
              </Text>
            ))}
          </Card>
        ) : null}

        {p.notes ? (
          <Card style={{ gap: space[1] }}>
            <Text variant="caption" muted>
              Notes
            </Text>
            <Text>{p.notes}</Text>
          </Card>
        ) : null}

        {p.terms ? (
          <Card style={{ gap: space[1] }}>
            <Text variant="caption" muted>
              Terms & conditions
            </Text>
            <Text>{p.terms}</Text>
          </Card>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: p?.number ?? 'Proposal',
          headerShadowVisible: false,
          headerTintColor: colors.primary,
        }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{
          padding: space[4],
          paddingBottom: insets.bottom + space[8],
          gap: space[5],
        }}
        refreshControl={
          <PullRefresh onRefresh={() => q.refetch()} />
        }
      >
        <QueryRefreshNotice query={q} />

        {body}
        {p ? (
          <ProposalPreview
            visible={previewOpen}
            onClose={() => setPreviewOpen(false)}
            data={{
              number: p.number,
              title: p.title,
              customerName: p.customer.name,
              customerPhone: formatPhone(p.customer.phone),
              city: p.customer.city,
              siteAddress: p.customer.siteAddress,
              items: p.items,
              discount: p.discount,
              gstPercent: p.gstPercent,
              notes: p.notes,
              terms: p.terms,
              validUntil: p.validUntil,
            }}
          />
        ) : null}
      </ScrollView>

      <BottomSheet
        visible={addFilesOpen}
        onClose={() => setAddFilesOpen(false)}
        title="Add proposal files"
        subtitle="Choose where to select the files you want to share."
      >
        <View style={{ gap: space[2] }}>
          <Button title="Choose photos" variant="outline" onPress={() => { setAddFilesOpen(false); void attachPhoto(); }} fullWidth />
          <Button title="Choose files or videos" variant="outline" onPress={() => { setAddFilesOpen(false); void attachDocument(); }} fullWidth />
          <Text variant="caption" muted>Files and videos selected from your device can be up to 25 MB each.</Text>
        </View>
      </BottomSheet>

      <BottomSheet
        visible={waOpen}
        onClose={() => { if (!send.isPending && !sendWa.isPending) setWaOpen(false); }}
        title={manualResult?.delivery === 'sent' ? `Sent to ${formatPhone(manualResult.sentTo ?? '')}` : manualResult ? 'Share proposal link' : p?.status === 'DRAFT' ? 'Send on WhatsApp' : 'Send on WhatsApp again'}
        subtitle={
          manualResult?.delivery === 'sent'
            ? 'The customer receives a WhatsApp message with a button to open the proposal.'
            : manualResult?.delivery === 'not_configured'
              ? 'WhatsApp sending is not set up, so nothing was sent. Share the link yourself.'
              : manualResult
                ? 'The customer’s link stays the same each time you send this proposal.'
            : p?.status === 'DRAFT'
              ? 'Sending marks this proposal as sent and freezes it.'
              : 'The customer gets the proposal link as a WhatsApp message.'
        }
        footer={
          manualResult ? (
            <Button title="Done" onPress={() => setWaOpen(false)} fullWidth />
          ) : (
            <View style={{ gap: space[2] }}>
              <Button
                title="Confirm and send"
                size="lg"
                loading={sendWa.isPending}
                disabled={!phoneOk || send.isPending || !tplState.canSubmit}
                onPress={confirmWa}
                fullWidth
              />
              <Button
                title="Share the link myself instead"
                variant="outline"
                loading={send.isPending}
                disabled={sendWa.isPending}
                onPress={shareMyselfFromWa}
                fullWidth
              />
            </View>
          )
        }
      >
        {manualResult ? (
          <View style={{ gap: space[3] }}>
            <View style={styles.waPreview}>
              <Text variant="caption" color={colors.inkDeep} selectable>
                {manualResult.publicUrl}
              </Text>
            </View>
            <Button
              title={copiedLink ? 'Link copied' : 'Copy link'}
              onPress={() => copyPublicUrl(manualResult.publicUrl)}
              fullWidth
            />
            {manualResult.whatsappUrl && manualResult.delivery !== 'sent' ? (
              <Button
                title="Open WhatsApp"
                variant="outline"
                onPress={() => void openLink(manualResult.whatsappUrl!).then((opened) => {
                  if (!opened) Alert.alert('Could not open WhatsApp', 'Copy the link and share it manually.');
                })}
                fullWidth
              />
            ) : null}
          </View>
        ) : (
          <View style={{ gap: space[3] }}>
            {templatesQ.isPending && templatesQ.fetchStatus !== 'idle' ? <Skeleton height={36} /> : null}
            {templateChoices.length > 0 ? (
              <View style={{ gap: space[2] }}>
                <Text variant="caption" muted>
                  {hasQuotation ? 'Attach the quotation PDF' : 'Message template'}
                </Text>
                <View style={styles.chipWrap}>
                  {[{ id: '', name: hasQuotation ? 'No, send the link' : 'Default message' }, ...templateChoices].map((t) => {
                    const active = templateId === t.id;
                    return (
                      <PressableScale
                        key={t.id || 'default'}
                        onPress={() => {
                          setTemplateId(t.id);
                          setTplValues({});
                          setHeaderLink('');
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          variant="caption"
                          color={active ? colors.primaryForeground : colors.inkDeep}
                          style={p?.kind === 'BROCHURE' && t.id ? styles.brochureChipText : undefined}
                        >
                          {p?.kind === 'BROCHURE' && t.id ? brochureTitle(t) : t.name.replace(/[_-]+/g, ' ')}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              </View>
            ) : null}
            {template ? (
              <View style={{ gap: space[2] }}>
                {fillableSlots(template).map((v) => {
                  const label =
                    v.id === 'body.1' && p?.kind === 'BROCHURE'
                      ? 'Name in the message'
                      : slotLabel(v.id, template.name);
                  return (
                    <View key={v.id} style={{ gap: space[1] }}>
                      <Text variant="caption" muted>{label}</Text>
                      <TextInput
                        value={tplValue(v.id)}
                        onChangeText={(t) => setTplValues((s) => ({ ...s, [v.id]: t }))}
                        style={styles.input}
                        accessibilityLabel={label}
                      />
                    </View>
                  );
                })}
                {tplState.needsHeaderLink ? (
                  <View style={{ gap: space[1] }}>
                    <Text variant="caption" muted>Cover image link (https)</Text>
                    <TextInput
                      value={headerLink}
                      onChangeText={setHeaderLink}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      placeholder="https://"
                      placeholderTextColor={colors.placeholder}
                      style={styles.input}
                      accessibilityLabel="Cover image link"
                    />
                    {tplState.headerLinkInvalid ? (
                      <Text variant="caption" color={colors.destructive}>The link must start with https://</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
            {p ? (
              template ? (
                <View style={{ gap: space[1] }}>
                  <Text variant="caption" muted>Live preview</Text>
                  <TemplatePreview
                    template={template}
                    values={{ 'body.1': firstName, ...tplValues }}
                    headerImageUrl={effectiveHeaderLink || null}
                  />
                </View>
              ) : (
                <View style={styles.waPreview}>
                  <Text variant="caption" color={colors.inkMuted}>
                    Message preview
                  </Text>
                  <Text variant="caption" color={colors.inkDeep}>
                    Hello {firstName}, your proposal {p.number} is ready to view. Tap the button below to open it.
                  </Text>
                  <Text variant="caption" color={colors.primary}>View proposal</Text>
                </View>
              )
            ) : null}
            <View style={{ gap: space[1] }}>
              <Text variant="caption" muted>
                Send to (changes only this message, not the lead)
              </Text>
              <PhoneField value={phone} onChangeText={setPhone} accessibilityLabel="WhatsApp number" />
              {!phoneOk ? (
                <Text variant="caption" color={colors.destructive}>
                  Enter a valid mobile number (India +91, Bhutan +975, or Nepal +977)
                </Text>
              ) : null}
              {sendWa.isError ? (
                <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
                  {sendWa.error.message}
                  {p?.status === 'DRAFT'
                    ? ' The proposal is now frozen: you can try again or share the link yourself.'
                    : ''}
                </Text>
              ) : null}
              {send.isError ? (
                <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
                  {send.error.message}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </BottomSheet>

      <BottomSheet
        visible={shareConfirmOpen}
        onClose={() => setShareConfirmOpen(false)}
        title="Share this draft?"
        subtitle="Sharing the link marks this proposal as sent and freezes it. To change it afterwards, duplicate it into a new draft."
        footer={
          <Button
            title="Mark as sent and share"
            size="lg"
            loading={send.isPending}
            onPress={confirmShare}
            fullWidth
          />
        }
      >
        {send.isError ? (
          <Text variant="caption" color={colors.destructive} accessibilityRole="alert">
            {send.error.message}
          </Text>
        ) : null}
      </BottomSheet>
    </>
  );
}

/** A proposal with no files and no quotation lines has nothing for the customer to open yet. */
const nothingToSend = (p: ProposalDto) =>
  p.kind === 'FILES' && p.files.length === 0 && p.items.length === 0;

/** The quotation PDF the customer gets: public once the proposal is sent (same link base as the page). */
const quotationPdfUrl = (publicUrl: string | null) =>
  publicUrl ? publicUrl.replace(/\/p\/([^/?#]+).*$/, '/api/public/proposals/$1/quotation.pdf') : null;

/** A quotation built from line items: units, rates, discount, GST and the grand total. */
function QuotationCard({
  p,
  onEdit,
  onPreview,
}: {
  p: ProposalDto;
  onEdit: () => void;
  onPreview: () => void;
}) {
  const pdfUrl = quotationPdfUrl(p.publicUrl);
  return (
    <Card style={{ gap: space[3] }}>
      <Text variant="section">Quotation</Text>
      {p.items.map((item, idx) => (
        <View key={`${item.title}-${idx}`} style={styles.itemRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label">{item.title}</Text>
            <Text variant="caption" muted style={{ fontVariant: ['tabular-nums'] }}>
              {item.quantity} {item.unit} × {formatINR(item.unitPrice)}
            </Text>
          </View>
          <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
            {formatINR(item.lineTotal)}
          </Text>
        </View>
      ))}
      <View style={styles.divider} />
      <View style={styles.totalLine}>
        <Text muted>Subtotal</Text>
        <Text style={{ fontVariant: ['tabular-nums'] }}>{formatINR(p.subtotal)}</Text>
      </View>
      {p.discount > 0 ? (
        <View style={styles.totalLine}>
          <Text muted>Discount</Text>
          <Text color={colors.primary} style={{ fontVariant: ['tabular-nums'] }}>
            − {formatINR(p.discount)}
          </Text>
        </View>
      ) : null}
      {p.gstPercent > 0 ? (
        <View style={styles.totalLine}>
          <Text muted>GST {p.gstPercent}%</Text>
          <Text style={{ fontVariant: ['tabular-nums'] }}>{formatINR(p.taxAmount)}</Text>
        </View>
      ) : null}
      <View style={styles.totalLine}>
        <Text variant="section">Grand total</Text>
        <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>
          {formatINR(p.total)}
        </Text>
      </View>
      <Text variant="caption" muted>Becomes the project’s order value when the lead is won.</Text>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          {pdfUrl ? (
            <Button
              title="Open PDF"
              variant="outline"
              onPress={() =>
                void Linking.openURL(pdfUrl).catch(() =>
                  Alert.alert('Could not open the PDF', 'Try again in a moment.'),
                )
              }
              fullWidth
            />
          ) : (
            <Button title="Preview" variant="outline" onPress={onPreview} fullWidth />
          )}
        </View>
        {p.status === 'DRAFT' ? (
          <View style={{ flex: 1 }}>
            <Button title="Edit quotation" variant="outline" onPress={onEdit} fullWidth />
          </View>
        ) : null}
      </View>
    </Card>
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
  chipActive: { backgroundColor: colors.tealStrong, borderColor: colors.tealStrong },
  brochureChipText: { textTransform: 'capitalize' },
  phoneInput: {
    height: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
  leadLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    minHeight: hit,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space[3],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  totalLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  uploadArea: {
    minHeight: 140,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: radius.lg,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space[4],
    gap: space[2],
  },
  waPreview: {
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    gap: 4,
  },
});
