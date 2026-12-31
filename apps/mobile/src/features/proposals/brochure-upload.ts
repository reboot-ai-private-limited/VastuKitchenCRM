import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File as LocalFile } from 'expo-file-system';
import { signProposalFileUpload } from '@/lib/api/endpoints/proposals';
import { MAX_IMAGE_BYTES, postToTicket, type PickedImage } from '@/lib/api/upload';
export async function uploadBrochureFile(id: string, f: PickedImage & { isImage: boolean }) {
  let temp: LocalFile | undefined;
  try {
    let file = { uri: f.uri, name: f.name, type: f.type };
    if (f.isImage) {
      if (f.type !== 'image/webp') {
        const context = ImageManipulator.manipulate(f.uri);
        try {
          const image = await context.renderAsync();
          try {
            const result = await image.saveAsync({ format: SaveFormat.WEBP, compress: 0.94 });
            temp = new LocalFile(result.uri);
            if (!temp.size || temp.size > MAX_IMAGE_BYTES)
              throw new Error('WebP photo must be under 10 MB.');
          } finally {
            image.release();
          }
        } finally {
          context.release();
        }
      }
      file = {
        uri: temp?.uri ?? f.uri,
        name: f.name.replace(/\.[^.]+$/, '') + '.webp',
        type: 'image/webp',
      };
    }
    return await postToTicket(await signProposalFileUpload(id), file, () => {});
  } finally {
    if (temp?.exists) temp.delete();
  }
}
