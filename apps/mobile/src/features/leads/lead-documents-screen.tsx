import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSession } from '@/lib/auth/session';
import { DocScopeContext } from '@/features/projects/docs-scope';
import { PhotoViewer, type ViewerPhoto } from '@/features/projects/photo-viewer';
import { DocsSegment } from '@/features/projects/project-segments';

/** The project Docs screen over a lead's own documents. Admin and Sales add; nothing here is shared. */
export function LeadDocumentsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useSession();
  const canEdit = user?.role === 'ADMIN' || user?.role === 'SALES';
  const [viewer, setViewer] = useState<{ photos: ViewerPhoto[]; index: number } | null>(null);
  return (
    <DocScopeContext.Provider value="leads">
      <Stack.Screen options={{ headerShown: true, title: 'Documents' }} />
      <DocsSegment
        project={{ id, stage: 'DESIGN' }}
        canEdit={canEdit}
        onOpenPhotos={(photos, index) => setViewer({ photos, index })}
      />
      {viewer ? (
        <PhotoViewer photos={viewer.photos} startIndex={viewer.index} onClose={() => setViewer(null)} />
      ) : null}
    </DocScopeContext.Provider>
  );
}
