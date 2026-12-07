import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { folderTree } from './folder-tree';

const folders = [
  { id: 'todos', parentId: null, name: 'To-dos' },
  { id: 'design', parentId: null, name: 'Design' },
  { id: 'measure', parentId: 'todos', name: 'Site measurement' },
];
const shape = (rows: ReturnType<typeof folderTree>) => rows.map((r) => [r.folder.id, r.depth]);

describe('folder tree', () => {
  it('shows children only under an expanded folder, indented', () => {
    assert.deepEqual(shape(folderTree(folders, null, new Set())), [['design', 0], ['todos', 0]]);
    assert.deepEqual(shape(folderTree(folders, null, new Set(['todos']))), [
      ['design', 0],
      ['todos', 0],
      ['measure', 1],
    ]);
  });
});
