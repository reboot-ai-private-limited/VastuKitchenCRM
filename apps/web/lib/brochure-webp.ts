/** One full-resolution WebP per photo. Never fall back to uploading a source JPEG or PNG. */
export async function brochureWebp(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  const name = file.name.replace(/\.[^.]+$/, '') + '.webp';
  if (file.type === 'image/webp') {
    return file.name === name ? file : new File([file], name, { type: 'image/webp' });
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot convert the photo. Choose a WebP file.');
    ctx.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.94),
    );
    if (!blob?.size || blob.type !== 'image/webp')
      throw new Error('This browser cannot encode WebP. Choose a WebP file.');
    if (blob.size > 10 * 1024 * 1024)
      throw new Error(name + ' exceeds 10 MB. Choose a smaller photo.');
    return new File([blob], name, { type: 'image/webp' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
