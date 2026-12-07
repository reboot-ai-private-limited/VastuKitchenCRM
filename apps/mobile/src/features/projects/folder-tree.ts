/** The folders under one folder, as an expandable tree flattened for a list. */
export function folderTree<T extends { id: string; parentId: string | null; name: string }>(
  folders: T[],
  rootId: string | null,
  expanded: ReadonlySet<string>,
  depth = 0,
): { folder: T; depth: number; hasChildren: boolean }[] {
  return folders
    .filter((f) => f.parentId === rootId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((folder) => {
      const hasChildren = folders.some((f) => f.parentId === folder.id);
      return [
        { folder, depth, hasChildren },
        ...(expanded.has(folder.id) ? folderTree(folders, folder.id, expanded, depth + 1) : []),
      ];
    });
}
