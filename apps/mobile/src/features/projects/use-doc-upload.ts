import { useCallback, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { DOC_EXTENSIONS } from '@vastu/contracts';
import { registerProjectFile, signFileUpload } from '@/lib/api/endpoints/docs';
import { postToTicket } from '@/lib/api/upload';
import { useDocScope } from './docs-scope';

/** The server's own limit (UPLOAD_MAX_VIDEO_MB); it is re-checked there. */
export const MAX_DOC_BYTES = 60 * 1024 * 1024;
/** A file of that size needs longer than a photo does on a phone connection. */
const DOC_UPLOAD_TIMEOUT_MS = 10 * 60_000;

type Asset = { uri: string; name: string; mimeType?: string; size?: number };

const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

/** Picks documents from the phone and uploads them to a project's (or lead's) Docs, one at a time. */
export function useDocUpload(
  projectId: string | undefined,
  visibility: 'TEAM' | 'CLIENT',
  folderId?: string | null,
) {
  const qc = useQueryClient();
  const scope = useDocScope();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  /** Returns a message to show the person (errors, or skipped files), or null when all went well. */
  const upload = useCallback(async (assets: Asset[]): Promise<string | null> => {
    if (!projectId || assets.length === 0) return null;
    setBusy(true);
    const problems: string[] = [];
    try {
      let n = 0;
      for (const a of assets) {
        n += 1;
        setProgress(`Uploading ${n} of ${assets.length}`);
        const ext = extOf(a.name);
        if (!(DOC_EXTENSIONS as readonly string[]).includes(ext)) {
          problems.push(`${a.name}: this file type is not allowed.`);
          continue;
        }
        if (a.size && a.size > MAX_DOC_BYTES) {
          problems.push(`${a.name}: over 60 MB.`);
          continue;
        }
        try {
          const ticket = await signFileUpload(projectId, scope);
          const r = await postToTicket(
            ticket,
            { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' },
            () => undefined,
            DOC_UPLOAD_TIMEOUT_MS,
          );
          await registerProjectFile(projectId, {
            publicId: r.public_id,
            format: (r.format ?? ext).toLowerCase(),
            originalName: a.name,
            bytes: r.bytes ?? a.size ?? 1,
            ...(r.resource_type === 'image' || r.resource_type === 'raw' ? { resourceType: r.resource_type } : {}),
            visibility,
            ...(folderId ? { folderId } : {}),
          }, scope);
        } catch (e) {
          problems.push(`${a.name}: ${e instanceof Error ? e.message : 'upload failed.'}`);
        }
      }
    } finally {
      setBusy(false);
      setProgress(null);
      void qc.invalidateQueries({ queryKey: ['projects', 'files', projectId] });
      void qc.invalidateQueries({ queryKey: ['customer', 'files', projectId] });
      void qc.invalidateQueries({ queryKey: ['projects', 'posts', projectId] });
    }
    return problems.length ? problems.join('\n') : null;
  }, [projectId, visibility, folderId, qc, scope]);

  const pickAndUpload = useCallback(async (): Promise<string | null> => {
    if (!projectId) return null;
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' });
    return res.canceled ? null : upload(res.assets);
  }, [projectId, upload]);

  /** Photos and videos from the camera or the gallery, which the file picker makes hard to reach. */
  const captureAndUpload = useCallback(
    async (camera: boolean): Promise<string | null> => {
      if (!projectId) return null;
      const perm = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return 'Allow camera and photo access in Settings to add photos.';
      const opts = { mediaTypes: ['images' as const, 'videos' as const], quality: 0.7, exif: false };
      const res = camera
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true });
      if (res.canceled) return null;
      return upload(
        res.assets.map((a, i) => ({
          uri: a.uri,
          name: a.fileName ?? `photo-${Date.now()}-${i + 1}.${a.type === 'video' ? 'mp4' : 'jpg'}`,
          mimeType: a.mimeType,
          size: a.fileSize,
        })),
      );
    },
    [projectId, upload],
  );

  return { pickAndUpload, captureAndUpload, busy, progress };
}
