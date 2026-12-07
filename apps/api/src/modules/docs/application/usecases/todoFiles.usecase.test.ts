import { describe, expect, it } from 'vitest';
import { FakeFiles, FakeFolders } from '../testing/fakes.js';
import { SyncTodoFilesUseCase, type TodoFiles } from './todoFiles.usecase.js';

const change = (files: string[], add = true): TodoFiles => ({
  projectId: 'proj1',
  todoId: 't1',
  title: 'Cut list',
  tag: 'PRODUCTION',
  restricted: false,
  add,
  byId: 'u1',
  files: files.map((name) => ({ publicId: name, fileName: name, resourceType: 'raw' as const })),
});

describe('to-do files in Docs', () => {
  it('files them under To-dos and takes them out when removed from the to-do', async () => {
    const files = new FakeFiles();
    const folders = new FakeFolders();
    const sync = new SyncTodoFilesUseCase(files, folders);
    const listed = async () =>
      (await files.list({ projectId: 'proj1', visibilities: ['TEAM'] })).map((f) => f.name);

    await sync.execute(change(['a.pdf', 'voice.webm']));
    expect(folders.rows.map((f) => f.name)).toEqual(['To-dos', 'Cut list']);
    expect(await listed()).toEqual(['a.pdf']);

    await sync.execute(change(['a.pdf', 'b.xlsx'], false));
    expect(await listed()).toEqual(['a.pdf']);

    await sync.execute(change([]));
    expect(await listed()).toEqual([]);
  });
});
