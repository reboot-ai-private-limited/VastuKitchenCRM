'use client';

import { useMemo } from 'react';
import { UploadButton, UploadZone } from '@/components/docs/upload-zone';
import { useDocUploader } from '@/components/docs/use-doc-uploader';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LeadDocsContext } from '@/lib/api/docs';

interface Props {
  leadId: string;
  leadName: string;
  onClose: () => void;
}

/** Add files to a lead's documents without leaving the screen. */
export function UploadDocumentsDialog(props: Props) {
  return (
    <LeadDocsContext.Provider value={true}>
      <Body {...props} />
    </LeadDocsContext.Provider>
  );
}

function Body({ leadId, leadName, onClose }: Props) {
  const target = useMemo(() => ({ visibility: 'TEAM' as const }), []);
  const up = useDocUploader(leadId, target);
  return (
    <Dialog open onOpenChange={(o) => !o && !up.busy && onClose()}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload documents</DialogTitle>
          <DialogDescription>{leadName} · saved in the lead’s Documents.</DialogDescription>
        </DialogHeader>
        <UploadZone
          uploads={up.items}
          problems={up.problems}
          onAdd={up.add}
          onRetry={up.retry}
          onRemove={up.remove}
        >
          <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center text-sm">
            Drop files here, or choose them.
            <UploadButton onAdd={up.add} />
          </div>
        </UploadZone>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={up.busy}>
            {up.busy ? 'Uploading…' : 'Done'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
