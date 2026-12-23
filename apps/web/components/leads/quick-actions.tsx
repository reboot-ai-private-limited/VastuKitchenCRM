'use client';

import { LEAD_PRIORITIES, type LeadDto, type LeadPriority } from '@vastu/contracts';
import { Flag, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { ApiError } from '@/lib/api/client';
import { useUpdateLead } from '@/lib/api/leads';
import { PRIORITY_LABEL } from '@/lib/leads';

const NONE = 'NONE';

/** The "⋯" menu entries for people who can edit a lead. A Won lead keeps only the upload. */
export function LeadQuickActions({ lead, onUpload }: { lead: LeadDto; onUpload: () => void }) {
  const update = useUpdateLead(lead.id);
  // mutateAsync: the menu closes (and unmounts) before the answer comes back.
  const setPriority = (value: string) =>
    update
      .mutateAsync({ priority: value === NONE ? null : (value as LeadPriority) })
      .catch((e) => toast.error(e instanceof ApiError ? e.message : 'Could not set the priority'));

  return (
    <>
      {lead.status !== 'WON' && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Flag /> Change priority
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={lead.priority ?? NONE} onValueChange={setPriority}>
              {LEAD_PRIORITIES.map((p) => (
                <DropdownMenuRadioItem key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value={NONE}>None</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuItem onSelect={onUpload}>
        <Upload /> Upload documents
      </DropdownMenuItem>
    </>
  );
}
