'use client';

import { DEFAULT_PROJECT_TYPE_ID, type ProjectTypeDto } from '@vastu/contracts';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { useProductTypes } from '@/lib/api/product-types';
import { useCreateProjectType, useProjectTypes, useUpdateProjectType } from '@/lib/api/project-types';

const SELECT = 'border-input bg-card h-9 w-full min-w-0 rounded-md border px-2 text-sm';
const failed = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.');

/** Settings → Project types: kitchen, wardrobe … Each is a row; adding and editing happen in a dialog. */
export function ProjectTypesEditor() {
  const types = useProjectTypes();
  const products = useProductTypes();
  const [editing, setEditing] = useState<ProjectTypeDto | 'new' | null>(null);
  const list = types.data ?? [];

  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <div className="bg-muted/70 flex items-center justify-between gap-2 border-b px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold">Project types</h2>
          <p className="text-muted-foreground text-xs">
            Each type has its own Production to-do list (Settings → Production). A type with no to-dos starts projects with none.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Add type
        </Button>
      </div>
      <ul className="divide-y">
        {list.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {t.name} {t.archived && <Badge variant="secondary">Archived</Badge>}
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {t.interestKeys.length === 0
                  ? 'Not suggested for any lead interest'
                  : `Suggested for ${t.interestKeys.map((k) => products.label(k)).join(', ')}`}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setEditing(t)}>
              <Pencil /> Edit
            </Button>
          </li>
        ))}
        {types.isSuccess && list.length === 0 && (
          <li className="text-muted-foreground px-4 py-6 text-center text-sm">No project types yet.</li>
        )}
      </ul>
      {editing && (
        <TypeDialog
          type={editing === 'new' ? null : editing}
          all={list}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** One dialog for both: a new type (name, interests, start empty or copy) and an existing one. */
function TypeDialog({
  type,
  all,
  onClose,
}: {
  type: ProjectTypeDto | null;
  all: ProjectTypeDto[];
  onClose: () => void;
}) {
  const create = useCreateProjectType();
  const update = useUpdateProjectType();
  const products = useProductTypes();
  const [name, setName] = useState(type?.name ?? '');
  const [keys, setKeys] = useState<string[]>(type?.interestKeys ?? []);
  const [from, setFrom] = useState('');
  const taken = all.some((t) => t.id !== type?.id && t.name.toLowerCase() === name.trim().toLowerCase());
  const pending = create.isPending || update.isPending;
  const original = type?.id === DEFAULT_PROJECT_TYPE_ID;
  const valid = name.trim() !== '' && !taken;

  const done = (msg: string) => () => {
    toast.success(msg);
    onClose();
  };
  const save = () => {
    if (!valid || pending) return;
    if (type)
      update.mutate(
        { id: type.id, body: { name: name.trim(), interestKeys: keys } },
        { onSuccess: done('Saved'), onError: failed },
      );
    else
      create.mutate(
        { name: name.trim(), interestKeys: keys, ...(from ? { copyFromId: from } : {}) },
        { onSuccess: done(from ? 'Added, with a copy of that list' : 'Added, with no to-dos yet'), onError: failed },
      );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{type ? `Edit ${type.name}` : 'Add a project type'}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Name</span>
            <Input autoFocus value={name} maxLength={60} placeholder="e.g. Vanity" onChange={(e) => setName(e.target.value)} />
            {taken && <span className="text-danger text-xs">That name is taken.</span>}
          </label>

          {!type && (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">To-dos to start with</span>
              <select className={SELECT} value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">None: add them yourself in Production</option>
                {all.map((t) => (
                  <option key={t.id} value={t.id}>
                    Copy of {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <fieldset>
            <legend className="text-sm font-medium">Suggest this project when a won lead was interested in</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {products.options(keys).map(({ key: k }) => (
                <label key={k} className="flex items-center gap-1.5 text-sm">
                  <Checkbox
                    checked={keys.includes(k)}
                    onCheckedChange={(c) => setKeys((cur) => (c === true ? [...cur, k] : cur.filter((x) => x !== k)))}
                  />
                  {products.label(k)}
                </label>
              ))}
            </div>
          </fieldset>

          <DialogFooter className="sm:justify-between">
            {type && !original ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  update.mutate(
                    { id: type.id, body: { archived: !type.archived } },
                    { onSuccess: done(type.archived ? 'Restored' : 'Archived'), onError: failed },
                  )
                }
              >
                {type.archived ? 'Restore type' : 'Archive type'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={!valid || pending}>
                {type ? 'Save' : 'Add'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
