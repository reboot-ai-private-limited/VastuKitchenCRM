import { useState } from 'react';
import { Alert, View } from 'react-native';
import type { PostVisibility } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { space } from '@/constants/theme';
import { AudienceSwitch } from './post-composer';
import { useDocScope } from './docs-scope';
import { useDocUpload } from './use-doc-upload';

/** "Upload documents" button. Staff choose whether the client can see the files; customers' files are always shared. */
export function DocUploadBar({
  projectId,
  isCustomer,
  folderId,
}: {
  projectId: string | undefined;
  isCustomer?: boolean;
  folderId?: string | null;
}) {
  const [visibility, setVisibility] = useState<PostVisibility>('TEAM');
  // A lead's documents are never shared with the customer.
  const ofLead = useDocScope() === 'leads';
  const { pickAndUpload, captureAndUpload, busy, progress } = useDocUpload(
    projectId,
    isCustomer ? 'CLIENT' : ofLead ? 'TEAM' : visibility,
    folderId,
  );

  const report = (task: Promise<string | null>) => {
    void task.then((msg) => {
      if (msg) Alert.alert('Some files were not uploaded', msg);
    });
  };
  const run = () => report(pickAndUpload());

  return (
    <View style={{ gap: space[2] }}>
      {isCustomer || ofLead ? null : (
        <AudienceSwitch value={visibility} onChange={setVisibility} disabled={busy} />
      )}
      {ofLead ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Take photo"
              variant="outline"
              onPress={() => report(captureAndUpload(true))}
              disabled={busy || !projectId}
              fullWidth
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Gallery"
              variant="outline"
              onPress={() => report(captureAndUpload(false))}
              disabled={busy || !projectId}
              fullWidth
            />
          </View>
        </View>
      ) : null}
      <Button
        title={busy ? (progress ?? 'Uploading...') : 'Upload documents'}
        onPress={run}
        loading={busy}
        disabled={!projectId}
        fullWidth
      />
    </View>
  );
}
