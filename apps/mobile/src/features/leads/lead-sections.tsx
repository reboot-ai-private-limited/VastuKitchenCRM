import { queueUpload } from '@/lib/upload-queue';
import { brochureEngagement, sentBrochure, staffPreviewHash, type ProposalDto } from '@vastu/contracts';
import * as Clipboard from 'expo-clipboard';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Linking, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, type Href } from 'expo-router';
import {
  LEAD_WORK_KINDS,
  MAX_MEDIA_PER_VISIT,
  type DesignMediaInputDto,
  type LeadDesignDto,
  type LeadWorkKind,
} from '@vastu/contracts';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { PhotoGrid } from '@/components/ui/photo-grid';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { signLeadWork } from '@/lib/api/endpoints/leads';
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, postToTicket } from '@/lib/api/upload';
import { formatDate, formatINR, formatTime, timeAgo } from '@/lib/format';
import { PendingSyncBadge } from '@/offline';
import { useMyPermissions } from '@/features/hr/use-hr';
import { mayAddWork, mayMarkFinal } from './lead-helpers';
import { describeActivity, formatDuration, OUTCOME_LABEL } from './lead-meta';
import {
  useAddLeadWork,
  useLeadCalls,
  useLeadProposals,
  useLeadTimeline,
  useLeadWork,
  useMeasurementDeletion,
  usePendingForLead,
} from './use-leads';

const DESIGN_FILE_EXTS = new Set(['pdf', 'dwg', 'dxf', 'zip']);
const MAX_DESIGN_DOC_BYTES = 25 * 1024 * 1024;
const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

type DesignDraft = {
  key: string;
  kind: 'IMAGE' | 'VIDEO' | 'FILE';
  uri: string;
  name: string;
  mimeType: string;
  durationSec?: number;
  status: 'uploading' | 'done' | 'error';
  result?: DesignMediaInputDto;
  error?: string;
};

function SectionHead({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <Text variant="section" color={colors.inkDeep} style={{ flex: 1 }}>
        {title}
      </Text>
      {action}
    </View>
  );
}

function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <View style={{ gap: space[2], alignItems: 'flex-start' }}>
      <Text muted>Could not load {what}.</Text>
      <Button title="Retry" size="sm" variant="outline" onPress={onRetry} />
    </View>
  );
}

export function CallsSection({
  leadId,
  onLog,
  comingSoon,
}: {
  leadId: string;
  onLog?: () => void;
  comingSoon?: boolean;
}) {
  const q = useLeadCalls(leadId);
  const pending = usePendingForLead(leadId, 'call.record');
  return (
    <View style={{ gap: space[2] }}>
      <SectionHead
        title="Calls"
        action={
          onLog ? (
            <Button
              title={comingSoon ? 'Log call · Coming soon' : 'Log call'}
              size="sm"
              variant="outline"
              onPress={onLog}
            />
          ) : null
        }
      />
      {pending.length > 0 ? (
        <View style={styles.group}>
          {pending.map((p, i) => (
            <View key={p.id} style={[styles.item, i > 0 && styles.divider]}>
              <Text variant="caption" color={colors.inkMuted}>
                You · {timeAgo(new Date(p.capturedAt).toISOString())}
              </Text>
              <PendingSyncBadge filter={(item) => item.id === p.id} />
            </View>
          ))}
        </View>
      ) : null}
      {<><QueryRefreshNotice query={q} />{q.isPending ? <QueryLoading query={q}>{(
        <Text variant="caption" muted>
          Loading calls...
        </Text>
      )}</QueryLoading> : hasReadError(q) ? (
        <Failed what="calls" onRetry={() => void q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        pending.length > 0 ? null : (
          <Text variant="caption" muted>
            No calls logged yet.
          </Text>
        )
      ) : (
        <View style={styles.group}>
          {(q.data ?? []).map((c, i) => (
            <View key={c.id} style={[styles.item, i > 0 && styles.divider]}>
              <Text variant="label" color={colors.inkDeep}>
                {c.answered ? `Answered (${formatDuration(c.durationSec)})` : 'Not answered'}
                {c.outcome ? ` · ${OUTCOME_LABEL[c.outcome] ?? c.outcome}` : ''}
              </Text>
              <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
                {c.user.name} · {formatDate(c.startedAt)} {formatTime(c.startedAt)}
              </Text>
              {c.note ? <Text color={colors.inkDeep}>{c.note}</Text> : null}
            </View>
          ))}
        </View>
      )}</>}
    </View>
  );
}

export function ProposalsSection({ leadId, canCreate }: { leadId: string; canCreate: boolean }) {
  const router = useRouter();
  const q = useLeadProposals(leadId);
  return (
    <View style={{ gap: space[2] }}>
      <SectionHead
        title="Proposals"
        action={
          canCreate ? (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Button
                title="+ Brochure"
                size="sm"
                variant="outline"
                onPress={() => router.push(`/proposals/brochure?leadId=${encodeURIComponent(leadId)}` as Href)}
              />
              <Button
                title="+ Proposal"
                size="sm"
                variant="outline"
                onPress={() => router.push(`/proposals/new?leadId=${encodeURIComponent(leadId)}` as Href)}
              />
            </View>
          ) : null
        }
      />
      {<><QueryRefreshNotice query={q} />{q.isPending ? <QueryLoading query={q}>{(
        <Text variant="caption" muted>
          Loading proposals...
        </Text>
      )}</QueryLoading> : hasReadError(q) ? (
        <Failed what="proposals" onRetry={() => void q.refetch()} />
      ) : !q.data?.items.length ? (
        <Text variant="caption" muted>
          No proposals yet.
        </Text>
      ) : (
        <View style={styles.group}>
          {q.data.items.map((p, i) => (
            <View key={p.id}>
              <PressableScale
                onPress={() => router.push({ pathname: '/proposals/[id]', params: { id: p.id } } as Href)}
                style={[styles.item, i > 0 && styles.divider]}
              >
                <View style={styles.proposalTop}>
                  <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }} numberOfLines={1}>
                    {p.number} · {p.title}
                  </Text>
                  <Badge label={p.status === 'SENT' ? 'Sent' : 'Draft'} t={p.status === 'SENT' ? 'accent' : 'neutral'} />
                  <Feather name="chevron-right" size={16} color={colors.inkMuted} />
                </View>
                <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
                  {formatINR(p.total)}
                  {p.sentAt ? ` · sent ${timeAgo(p.sentAt)}` : ''}
                </Text>
              </PressableScale>
              {p.kind === 'BROCHURE' && p.status === 'SENT' && <BrochureActivity p={p} />}
            </View>
          ))}
        </View>
      )}</>}
    </View>
  );
}

const WORK_TEXT: Record<LeadWorkKind, { tab: string; noun: string; hint: string; done: string }> = {
  MEASUREMENT: {
    tab: 'Measurement',
    noun: 'measurement',
    hint: 'Measurement notes, sheet or site photos',
    done: 'Measurement done',
  },
  DESIGN: { tab: 'Design', noun: 'design', hint: 'Design notes or revision summary', done: 'Design done' },
  ESTIMATE: { tab: 'Estimate', noun: 'estimate', hint: 'Estimate or BOQ notes', done: 'Estimate done' },
};

/** Measurement, design and estimate entries behind three tabs. */
export function WorkSection({
  leadId,
  locked,
  ownerId,
}: {
  leadId: string;
  locked: boolean;
  ownerId: string | undefined;
}) {
  const { user } = useSession();
  const perms = useMyPermissions();
  // Open on the person's own department.
  const [selected, setKind] = useState<LeadWorkKind>(
    user?.role === 'MEASUREMENT' ? 'MEASUREMENT' : user?.role === 'ESTIMATION' ? 'ESTIMATE' : 'DESIGN',
  );
  const kind = user?.role === 'MEASUREMENT' ? 'MEASUREMENT' : user?.role === 'DESIGNER' ? 'DESIGN' : selected;
  return (
    <View style={{ gap: space[2] }}>
      {user?.role !== 'MEASUREMENT' && user?.role !== 'DESIGNER' && <View style={styles.tabs}>
        {LEAD_WORK_KINDS.map((k) => (
          <Chip key={k} label={WORK_TEXT[k].tab} active={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>}
      {/* Keyed, so a half-written entry never carries over to another tab. */}
      <WorkList
        key={kind}
        leadId={leadId}
        kind={kind}
        canSend={!locked && kind === 'ESTIMATE' && perms.data?.proposals.level === 'EDIT' &&
          (user?.role === 'ADMIN' || user?.role === 'SALES')}
        canAdd={!locked && mayAddWork(user?.role, kind) &&
          (user?.role !== 'DESIGNER' && user?.role !== 'MEASUREMENT' || perms.data?.leads.level === 'EDIT')}
        canFinal={perms.data?.leads.level === 'EDIT' && mayMarkFinal(user?.role, !!user?.isLead, kind, !!user && user.id === ownerId)}
      />
    </View>
  );
}

function WorkList({
  leadId,
  kind,
  canSend,
  canAdd: canComplete,
  canFinal,
}: {
  leadId: string;
  kind: LeadWorkKind;
  canSend: boolean;
  canAdd: boolean;
  canFinal: boolean;
}) {
  const router = useRouter();
  const text = WORK_TEXT[kind];
  const { user } = useSession();
  const admin = user?.role === 'ADMIN';
  const plural = `${text.noun}s`;
  const [trash, setTrash] = useState(false);
  const deleted = admin && trash;
  const q = useLeadWork(leadId, kind, deleted);
  const change = useMeasurementDeletion(leadId, kind);
  const changeEntry = (d: LeadDesignDto) => {
    const action = deleted ? 'Restore' : 'Delete';
    const detail = deleted ? 'The original files will be visible again.' : 'An admin can restore it with its files. Lead history stays unchanged.';
    Alert.alert(`${action} ${d.final ? 'final' : 'draft'} ${text.noun}?`,
      `${d.user.name} · ${new Date(d.at).toLocaleString()}\n${detail}`, [
        { text: 'Cancel', style: 'cancel' },
        { text: action, style: deleted ? 'default' : 'destructive', onPress: () =>
          change.mutate({ id: d.id, deleted: !deleted }, {
            onError: (e) => Alert.alert(`Could not update ${text.noun}`, e.message),
          }) },
      ]);
  };
  const complete = useAddLeadWork(leadId, kind);
  const [open, setOpen] = useState(false);
  const [final, setFinal] = useState(false);
  const [note, setNote] = useState('');
  const [items, setItems] = useState<DesignDraft[]>([]);
  const [editing, setEditing] = useState<LeadDesignDto | null>(null);
  const attachmentCount = items.length + (editing?.media.length ?? 0);
  const [error, setError] = useState<string | null>(null);

  const patchItem = useCallback((key: string, patch: Partial<DesignDraft>) => {
    setItems((cur) => cur.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  }, []);

  const uploadDraft = useCallback(
    async (draft: DesignDraft) => {
      patchItem(draft.key, { status: 'uploading', error: undefined });
      try {
        const r = await queueUpload(async () => {
          const ticket = await signLeadWork(leadId, kind);
          return postToTicket(
            ticket,
            { uri: draft.uri, name: draft.name, type: draft.mimeType },
            () => undefined,
          );
        });
        const rt =
          r.resource_type === 'image' || r.resource_type === 'video' || r.resource_type === 'raw'
            ? r.resource_type
            : undefined;
        const result: DesignMediaInputDto = {
          kind: draft.kind,
          publicId: r.public_id,
          fileName: draft.name,
          ...(r.width ? { width: r.width } : {}),
          ...(r.height ? { height: r.height } : {}),
          ...(r.bytes ? { bytes: r.bytes } : {}),
          ...(draft.durationSec != null ? { durationSec: draft.durationSec } : {}),
          ...(rt ? { resourceType: rt } : {}),
          ...(r.format ? { format: r.format.slice(0, 20) } : {}),
        };
        patchItem(draft.key, { status: 'done', result });
      } catch (e) {
        patchItem(draft.key, {
          status: 'error',
          error: e instanceof Error ? e.message : 'Upload failed',
        });
      }
    },
    [leadId, kind, patchItem],
  );

  const pushDrafts = useCallback(
    (incoming: DesignDraft[]) => {
      if (incoming.length === 0) return;
      setItems((cur) => [...cur, ...incoming]);
      incoming.forEach((d) => void uploadDraft(d));
    },
    [uploadDraft],
  );

  const pickMedia = async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError('Allow media access in Settings to attach photos or videos.');
    const room = Math.max(0, MAX_MEDIA_PER_VISIT - attachmentCount);
    if (room === 0) return setError(`You can attach up to ${MAX_MEDIA_PER_VISIT} files.`);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 0.75,
      exif: false,
    });
    if (res.canceled) return;
    const next: DesignDraft[] = [];
    for (const a of res.assets.slice(0, room)) {
      const isVideo = a.type === 'video' || (a.mimeType ?? '').startsWith('video/');
      const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (a.fileSize && a.fileSize > limit) {
        setError(isVideo ? 'Videos must be under 60 MB.' : 'Images must be under 10 MB.');
        continue;
      }
      next.push({
        key: `${Date.now()}-${Math.random()}`,
        kind: isVideo ? 'VIDEO' : 'IMAGE',
        uri: a.uri,
        name: a.fileName ?? `${isVideo ? 'video' : text.noun}-${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`,
        mimeType: a.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
        durationSec: isVideo && a.duration ? Math.round(a.duration / 1000) : undefined,
        status: 'uploading',
      });
    }
    pushDrafts(next);
  };

  const pickFiles = async () => {
    setError(null);
    const room = Math.max(0, MAX_MEDIA_PER_VISIT - attachmentCount);
    if (room === 0) return setError(`You can attach up to ${MAX_MEDIA_PER_VISIT} files.`);
    const res = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: '*/*',
    });
    if (res.canceled) return;
    const next: DesignDraft[] = [];
    for (const a of res.assets.slice(0, room)) {
      const ext = extOf(a.name);
      const mime = a.mimeType ?? 'application/octet-stream';
      const isImg = mime.startsWith('image/');
      const isVid = mime.startsWith('video/');
      if (!isImg && !isVid && !DESIGN_FILE_EXTS.has(ext)) {
        setError('Allowed files: images, videos, PDF, DWG, DXF, or ZIP.');
        continue;
      }
      const limit = isVid ? MAX_VIDEO_BYTES : isImg ? MAX_IMAGE_BYTES : MAX_DESIGN_DOC_BYTES;
      if (a.size && a.size > limit) {
        setError(`${a.name} exceeds the file size limit.`);
        continue;
      }
      next.push({
        key: `${Date.now()}-${Math.random()}`,
        kind: isVid ? 'VIDEO' : isImg ? 'IMAGE' : 'FILE',
        uri: a.uri,
        name: a.name,
        mimeType: mime,
        status: 'uploading',
      });
    }
    pushDrafts(next);
  };

  const begin = (entry: LeadDesignDto | null = null) => {
    setEditing(entry);
    setNote(entry?.note ?? '');
    setFinal(false);
    setItems([]);
    setError(null);
    complete.reset();
    setOpen(true);
  };

  const busy = items.some((x) => x.status === 'uploading');
  const failed = items.filter((item) => item.status === 'error');
  const uploadsDone = items.every((x) => x.status === 'done');

  const submit = () => {
    if (busy || !uploadsDone) {
      return setError('Wait for uploads to finish, or remove failed files.');
    }
    const media = items.flatMap((x) => (x.result ? [x.result] : []));
    const trimmed = note.trim();
    if (!trimmed && media.length === 0 && !editing?.media.length) {
      return setError('Add a note or attach at least one file.');
    }
    setError(null);
    complete.mutate(
      {
        ...(editing && { editEntry: { id: editing.id, previousNote: editing.note } }),
        ...(trimmed ? { note: trimmed } : {}),
        ...(media.length > 0 ? { media } : {}),
        // Always said: the server treats a design with no answer as final.
        final: canFinal && final,
      },
      {
        onSuccess: () => setOpen(false),
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : 'Could not save. Check your connection.'),
      },
    );
  };

  return (
    <View style={{ gap: space[2] }}>
      <SectionHead
        title={text.tab}
        action={canComplete && !deleted ? <Button title={`Add ${text.noun}`} size="sm" onPress={() => begin()} /> : null}
      />
      {admin && (
        <Button title={deleted ? `Back to ${plural}` : `Deleted ${plural}`}
          size="sm" variant="outline" onPress={() => setTrash(!trash)} />
      )}
      {<><QueryRefreshNotice query={q} />{q.isPending ? <QueryLoading query={q}>{(
        <Text variant="caption" muted>
          Loading...
        </Text>
      )}</QueryLoading> : hasReadError(q) ? (
        <Failed what={`the ${text.noun}`} onRetry={() => void q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <Text variant="caption" muted>
          {deleted ? `No deleted ${plural}.` : `No ${text.noun} added yet.`}
        </Text>
      ) : (
        <View style={styles.group}>
          {(q.data ?? []).map((d, i) => {
            const images = d.media.filter((m) => m.kind === 'IMAGE');
            const videos = d.media.filter((m) => m.kind === 'VIDEO');
            const files = d.media.filter((m) => m.kind === 'FILE');
            return (
              <View key={d.id} style={[styles.item, i > 0 && styles.divider]}>
                <View style={styles.proposalTop}>
                  <Text variant="caption" color={colors.inkMuted} style={[styles.tabular, { flex: 1 }]}>
                    {d.user.name} · {timeAgo(d.at)}
                  </Text>
                  <Badge label={d.final ? 'Final' : 'Draft'} t={d.final ? 'success' : 'neutral'} />
                </View>
                {deleted && d.deletedAt ? (
                  <Text variant="caption" muted>Deleted by {d.deletedBy} · {new Date(d.deletedAt).toLocaleString()}</Text>
                ) : null}
                {canSend && d.final && !deleted && d.media.length > 0 ? (
                  <Button
                    title="Send estimate to client"
                    size="sm"
                    onPress={() => router.push({
                      pathname: '/proposals/new', params: { leadId, estimateId: d.id },
                    } as Href)}
                  />
                ) : null}
                {canComplete && !deleted && (!d.final || canFinal) ? (
                  <Button title={`Edit ${text.noun}`} size="sm" onPress={() => begin(d)} />
                ) : null}
                {canComplete && (admin || (!d.final && d.user.id === user?.id)) ? (
                  <Button title={deleted ? `Restore ${text.noun}` : `Delete ${text.noun}`}
                    variant="outline" size="sm" disabled={change.isPending} onPress={() => changeEntry(d)} />
                ) : null}
                {d.note ? <Text color={colors.inkDeep}>{d.note}</Text> : null}
                {images.length > 0 ? (
                  <PhotoGrid
                    images={images.map((m) => ({
                      publicId: m.publicId,
                      url: m.url,
                      thumbUrl: m.thumbUrl ?? m.url,
                    }))}
                    label={`${text.tab} photo`}
                  />
                ) : null}
                {videos.length > 0 || files.length > 0 ? (
                  <View style={styles.fileList}>
                    {videos.map((m, idx) => (
                      <PressableScale
                        key={m.publicId}
                        onPress={() => void Linking.openURL(m.url)}
                        accessibilityRole="link"
                        style={styles.fileChip}
                      >
                        <Feather name="play-circle" size={15} color={colors.primaryPressed} />
                        <Text variant="caption" color={colors.inkDeep} numberOfLines={1} style={{ maxWidth: 200 }}>
                          {m.fileName ?? `Video ${idx + 1}`}
                        </Text>
                      </PressableScale>
                    ))}
                    {files.map((m, idx) => (
                      <PressableScale
                        key={m.publicId}
                        onPress={() => void Linking.openURL(m.downloadUrl || m.url)}
                        accessibilityRole="link"
                        style={styles.fileChip}
                      >
                        <Feather name="download" size={14} color={colors.primaryPressed} />
                        <Text variant="caption" color={colors.inkDeep} numberOfLines={1} style={{ maxWidth: 200 }}>
                          {m.fileName ?? `File ${idx + 1}`}
                        </Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}</>}

      {canComplete ? (
        <BottomSheet
          visible={open}
          onClose={() => setOpen(false)}
          title={editing ? `Edit ${text.noun}` : `Add ${text.noun}`}
          subtitle={
            editing ? 'Existing attachments are kept.' : final ? `Moves the lead to ${text.done}` : canFinal ? 'Saved as a draft' : 'Your team lead marks it final'
          }
          footer={
            <Button
              title={editing ? 'Save changes' : final ? 'Save as final' : 'Save draft'}
              size="lg"
              loading={complete.isPending}
              disabled={!uploadsDone}
              onPress={submit}
              fullWidth
            />
          }
        >
          <View style={{ gap: space[3] }}>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={`${text.hint} (optional)`}
              placeholderTextColor={colors.placeholder}
              multiline
              maxLength={2000}
              style={styles.input}
            />
            <View style={styles.attachActions}>
              <Button
                title="Photos / Videos"
                variant="outline"
                size="sm"
                disabled={attachmentCount >= MAX_MEDIA_PER_VISIT}
                onPress={() => void pickMedia()}
              />
              <Button
                title="PDF / CAD / ZIP"
                variant="outline"
                size="sm"
                disabled={attachmentCount >= MAX_MEDIA_PER_VISIT}
                onPress={() => void pickFiles()}
              />
              <Text variant="caption" muted style={{ marginLeft: 'auto', fontVariant: ['tabular-nums'] }}>
                {attachmentCount}/{MAX_MEDIA_PER_VISIT}
              </Text>
            </View>
            {failed.length > 0 ? (
              <View style={{ gap: space[1] }}>
                <Text variant="caption" color={colors.destructive}>
                  {failed[0]?.error} Retry or remove failed files before saving.
                </Text>
                <Button
                  title={`Retry failed uploads (${failed.length})`}
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onPress={() => failed.forEach((item) => void uploadDraft(item))}
                />
              </View>
            ) : null}
            {items.length > 0 ? (
              <View style={styles.draftList}>
                {items.map((item) => (
                  <View key={item.key} style={styles.draftRow}>
                    <Feather
                      name={item.kind === 'VIDEO' ? 'video' : item.kind === 'FILE' ? 'file' : 'image'}
                      size={16}
                      color={colors.inkMuted}
                    />
                    <Text variant="caption" color={colors.inkDeep} numberOfLines={1} style={{ flex: 1 }}>
                      {item.name}
                    </Text>
                    {item.status === 'uploading' ? (
                      <Text variant="caption" muted>
                        Uploading...
                      </Text>
                    ) : item.status === 'error' ? (
                      <Text variant="caption" color={colors.primary} onPress={() => void uploadDraft(item)}>
                        Retry
                      </Text>
                    ) : (
                      <Feather name="check" size={15} color={colors.primary} />
                    )}
                    <PressableScale
                      onPress={() => setItems((cur) => cur.filter((x) => x.key !== item.key))}
                      accessibilityLabel={`Remove ${item.name}`}
                      hitSlop={8}
                    >
                      <Feather name="x" size={16} color={colors.inkMuted} />
                    </PressableScale>
                  </View>
                ))}
              </View>
            ) : null}
            {!editing && canFinal ? (
              <View style={styles.proposalTop}>
                <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
                  This is the final {text.noun}
                </Text>
                <Switch
                  value={final}
                  onValueChange={setFinal}
                  trackColor={{ true: colors.primary }}
                  accessibilityLabel={`Final ${text.noun}`}
                />
              </View>
            ) : null}
            {error ? (
              <Text variant="caption" color={colors.destructive}>
                {error}
              </Text>
            ) : null}
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

function BrochureActivity({ p }: { p: ProposalDto }) {
  const router = useRouter();
  const url = p.publicUrl;
  return (
    <View style={{ gap: space[1], paddingVertical: space[2] }}>
      <Text variant="caption">{brochureEngagement(p, timeAgo)}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
        {url && (
          <Button
            size="sm"
            variant="outline"
            title="Customer preview"
            onPress={() =>
              void Linking.openURL(url + staffPreviewHash).catch(() =>
                Alert.alert('Could not open preview'),
              )
            }
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          title="View details"
          onPress={() => router.push({ pathname: '/proposals/[id]', params: { id: p.id } } as Href)}
        />
        {url && (
          <Button
            size="sm"
            variant="ghost"
            title="Copy link"
            onPress={() =>
              void Clipboard.setStringAsync(url)
                .then((ok) => Alert.alert(ok ? 'Link copied' : 'Could not copy link'))
                .catch(() => Alert.alert('Could not copy link'))
            }
          />
        )}
      </View>
    </View>
  );
}

export function TimelineSection({ leadId, showBrochures = false }: { leadId: string; showBrochures?: boolean }) {
  const proposals = useLeadProposals(leadId, showBrochures);
  const { user } = useSession();
  const q = useLeadTimeline(leadId);
  return (
    <View style={{ gap: space[2] }}>
      <SectionHead title="Timeline" />
      {<><QueryRefreshNotice query={q} />{q.isPending ? <QueryLoading query={q}>{(
        <Text variant="caption" muted>
          Loading timeline...
        </Text>
      )}</QueryLoading> : hasReadError(q) ? (
        <Failed what="the timeline" onRetry={() => void q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <Text variant="caption" muted>
          Nothing has happened on this lead yet.
        </Text>
      ) : (
        <View>
          {(q.data ?? []).map((a, i) => {
            const { title, detail } = describeActivity(a);
            const brochure = showBrochures && sentBrochure(a, proposals.data?.items ?? []);
            const actor = a.by?.name ?? 'System';
            const cleanedDetail = detail
              ? detail
                  .split(' · ')
                  .filter((part) => !a.by?.name || part !== `By ${a.by.name}`)
                  .join(' · ')
              : '';
            const isLast = i === (q.data ?? []).length - 1;
            return (
              <View key={a.id} style={styles.timelineRow}>
                <View style={styles.timelineRail}>
                  <Avatar name={actor} size={32} accent={a.by?.id === user?.id} />
                  {!isLast ? <View style={styles.timelineBar} /> : null}
                </View>
                <View style={[styles.timelineBody, !isLast && styles.timelineBodyGap]}>
                  <Text variant="label" color={colors.inkDeep} style={{ fontFamily: font.medium }}>
                    {title}
                  </Text>
                  <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
                    {actor} · {formatDate(a.at)} · {formatTime(a.at)}
                  </Text>
                  {cleanedDetail ? (
                    <Text variant="caption" color={colors.inkDeep}>
                      {cleanedDetail}
                    </Text>
                  ) : null}
                  {brochure && <BrochureActivity p={brochure} />}
                </View>
              </View>
            );
          })}
        </View>
      )}</>}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space[2],
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  group: {
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
  },
  item: {
    paddingVertical: space[3],
    gap: 5,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  proposalTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: space[3],
  },
  timelineRail: {
    width: 32,
    alignItems: 'center',
  },
  timelineBar: {
    flex: 1,
    width: 2,
    minHeight: 16,
    marginVertical: 4,
    borderRadius: 1,
    backgroundColor: colors.border,
  },
  timelineBody: {
    flex: 1,
    gap: 2,
    paddingTop: 2,
  },
  timelineBodyGap: {
    paddingBottom: space[4],
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  fileList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[2],
  },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space[3],
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  attachActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  draftList: {
    backgroundColor: colors.pageSoft,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: space[3],
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
  },
  input: {
    minHeight: 80,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.background,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
    textAlignVertical: 'top',
  },
});
