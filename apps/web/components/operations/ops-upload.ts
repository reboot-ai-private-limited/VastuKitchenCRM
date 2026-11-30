import type { OpsMediaInputDto } from '@vastu/contracts';
import { signOpsUpload } from '@/lib/api/operations';
import { mediaKindOf } from '@/lib/operations';
import { uploadFileToTicket } from '@/lib/upload-file';

/** Uploads one file into the project's ops folder and returns what the API needs to attach it. */
export async function uploadOpsFile(
  projectId: string,
  file: File,
  durationSec?: number,
): Promise<OpsMediaInputDto> {
  const ticket = await signOpsUpload(projectId);
  const up = await uploadFileToTicket(ticket, file, () => {});
  const kind = mediaKindOf(file);
  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() : undefined;
  return {
    kind,
    publicId: up.publicId,
    fileName: file.name,
    bytes: up.bytes,
    // Storage keeps audio and video as `video` assets.
    resourceType: kind === 'AUDIO' || kind === 'VIDEO' ? 'video' : up.resourceType,
    ...(ext && ext.length <= 20 ? { format: ext } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
  };
}
