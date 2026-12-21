/** The Google review asked for before handover: send the link, then confirm it was left. */
import { useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReviewShareChannel } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhotoAttachBar } from '@/components/ui/photo-attach-bar';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { usePhotoAttachments } from '@/features/projects/use-photo-attachments';
import { getHandoverReview, postHandoverReview } from '@/lib/api/endpoints/projects';
import { formatDay, businessDate } from '@/lib/format';
import { whatsappUrlFor } from '@/lib/phone';

const VIA: Record<ReviewShareChannel, string> = {
  WHATSAPP: 'on WhatsApp',
  MESSAGE: 'as a copied message',
  LINK: 'as a copied link',
};

const day = (at: string) => formatDay(businessDate(at));
const failed = (e: unknown) =>
  Alert.alert(
    'Could not save',
    e instanceof Error ? e.message : 'Check your connection and try again.',
  );

export function ReviewPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const key = ['projects', 'review', projectId];
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getHandoverReview(projectId, signal),
    retry: false,
  });
  const save = useMutation({
    mutationFn: ({ step, body }: { step: 'shared' | 'done' | 'waive'; body: unknown }) =>
      postHandoverReview(projectId, step, body),
    onSuccess: (review) => {
      qc.setQueryData(key, review);
      void qc.invalidateQueries({ queryKey: ['projects'], refetchType: 'active' });
    },
    onError: failed,
  });
  const photo = usePhotoAttachments(projectId, 1);
  const [reason, setReason] = useState('');
  const [waiving, setWaiving] = useState(false);
  const r = q.data;
  if (!r) return null;

  const share = (via: ReviewShareChannel) => save.mutate({ step: 'shared', body: { via } });
  const copy = (text: string, via: ReviewShareChannel) =>
    void Clipboard.setStringAsync(text).then(() => {
      share(via);
      Alert.alert(via === 'LINK' ? 'Link copied' : 'Message copied');
    });
  const whatsapp = () => {
    const url = whatsappUrlFor(r.customer.phone, r.message ?? '');
    if (!url) return Alert.alert('The customer has no usable phone number');
    void Linking.openURL(url).then(
      () => share('WHATSAPP'),
      () => Alert.alert('Could not open WhatsApp'),
    );
  };
  const cleared = !!r.done || !!r.waived;

  return (
    <View style={styles.box}>
      <Text variant="label">Google review</Text>
      <Text variant="caption" muted>
        {r.done
          ? `Done: confirmed by ${r.done.by.name} on ${day(r.done.at)}.`
          : r.waived
            ? `Not required. ${r.waived.by.name}: ${r.waived.reason}`
            : 'Needed before handover.'}
      </Text>
      {r.shared ? (
        <Text variant="caption" muted>
          Link sent {VIA[r.shared.via]} by {r.shared.by.name} on {day(r.shared.at)}.
        </Text>
      ) : null}
      {r.done?.proofUrl ? (
        <Button
          title="View screenshot"
          variant="ghost"
          onPress={() => void Linking.openURL(r.done!.proofUrl!)}
        />
      ) : null}

      {r.canAct && !r.done ? (
        <>
          {r.link ? (
            <>
              <Button
                title="Send on WhatsApp"
                onPress={whatsapp}
                disabled={!r.customer.phone}
                fullWidth
              />
              <View style={styles.row}>
                <Button
                  title="Copy message"
                  variant="outline"
                  onPress={() => copy(r.message!, 'MESSAGE')}
                />
                <Button title="Copy link" variant="outline" onPress={() => copy(r.link!, 'LINK')} />
              </View>
            </>
          ) : (
            <Text variant="caption" color={colors.destructive}>
              No Google review link yet. An Admin adds it in Settings.
            </Text>
          )}
          <Text variant="caption" muted>
            Screenshot of the review (optional)
          </Text>
          <PhotoAttachBar
            items={photo.items}
            problem={photo.problem}
            onCamera={() => void photo.takePhoto()}
            onGallery={() => void photo.pickFromGallery()}
            onRemove={photo.remove}
            onRetry={photo.retry}
          />
          <Button
            title="Review done"
            variant="success"
            fullWidth
            loading={save.isPending}
            disabled={!photo.uploadsDone}
            onPress={() =>
              save.mutate({ step: 'done', body: photo.images[0] ? { proof: photo.images[0] } : {} })
            }
          />
        </>
      ) : null}

      {r.canWaive && !cleared ? (
        waiving ? (
          <>
            <Input
              value={reason}
              onChangeText={setReason}
              placeholder="Why is there no review?"
              maxLength={500}
            />
            <Button
              title="Allow handover"
              variant="outline"
              disabled={reason.trim().length < 3}
              onPress={() => save.mutate({ step: 'waive', body: { reason: reason.trim() } })}
            />
          </>
        ) : (
          <Button
            title="Hand over without a review…"
            variant="ghost"
            onPress={() => setWaiving(true)}
          />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.background,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
