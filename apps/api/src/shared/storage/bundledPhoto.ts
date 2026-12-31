/** Approved catalogue photos shipped in web/public, independent of customer uploads. */
export function bundledPhoto(root: string, publicId: string, webBase?: string) {
  const prefix = root + '/brochure-master/catalog-';
  if (!webBase || !publicId.startsWith(prefix)) return undefined;
  const name = publicId.slice(prefix.length);
  if (!/^[a-z0-9-]+\.webp$/.test(name)) return undefined;
  return new URL('/images/modular-kitchen/' + name, webBase).href;
}
