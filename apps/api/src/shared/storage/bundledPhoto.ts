import { brochureCatalogPath } from '@vastu/contracts';

export function bundledPhoto(root: string, publicId: string, webBase?: string) {
  if (
    !webBase ||
    ![root, 'Vaastu'].some((prefix) => publicId.startsWith(prefix + '/brochure-master/catalog-'))
  )
    return undefined;
  const path = brochureCatalogPath(publicId);
  return path ? new URL(path, webBase).href : undefined;
}
