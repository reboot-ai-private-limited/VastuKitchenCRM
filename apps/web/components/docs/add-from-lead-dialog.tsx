'use client';

import type { LeadFileDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api/client';
import { useAddFromLead } from '@/lib/api/docs';
import { formatBytes } from '@/lib/docs';

const SOURCE: Record<LeadFileDto['source'], string> = {
  DOCUMENT: 'Lead documents',
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
};

/** Pick files from the project's lead. They are linked, not copied, and start as team only. */
export function AddFromLeadDialog({
  projectId,
  files,
  folderId,
  onClose,
}: {
  projectId: string;
  files: LeadFileDto[];
  folderId: string | null;
  onClose: () => void;
}) {
  const add = useAddFromLead(projectId);
  const [picked, setPicked] = useState<string[]>([]);
  const groups = (Object.keys(SOURCE) as LeadFileDto['source'][])
    .map((source) => ({ source, files: files.filter((f) => f.source === source) }))
    .filter((g) => g.files.length > 0);

  const submit = () =>
    add.mutate(
      { publicIds: picked, ...(folderId ? { folderId } : {}) },
      {
        onSuccess: ({ added }) => {
          toast.success(added === 1 ? 'File added' : `${added} files added`);
          onClose();
        },
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t add the files.'),
      },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !add.isPending && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add from lead</DialogTitle>
          <DialogDescription>
            Files already on the customer’s lead. They are added as team only.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {groups.map((g) => (
            <fieldset key={g.source} className="space-y-1">
              <legend className="text-muted-foreground mb-1 text-xs font-semibold">
                {SOURCE[g.source]}
              </legend>
              {g.files.map((f) => (
                <label key={f.publicId} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={f.added || picked.includes(f.publicId)}
                    disabled={f.added}
                    onCheckedChange={(c) =>
                      setPicked((p) =>
                        c === true ? [...p, f.publicId] : p.filter((x) => x !== f.publicId),
                      )
                    }
                  />
                  <a href={f.url} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">
                    {f.name}
                  </a>
                  <span className="text-muted-foreground ml-auto shrink-0 text-xs">
                    {f.added ? 'Already added' : formatBytes(f.bytes)}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={add.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={picked.length === 0 || add.isPending}>
            {add.isPending ? 'Adding…' : `Add ${picked.length || ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
