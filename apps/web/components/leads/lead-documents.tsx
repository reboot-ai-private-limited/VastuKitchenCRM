'use client';

import { DocsTab } from '@/components/docs/docs-tab';
import { LeadDocsContext } from '@/lib/api/docs';

/** The project Docs screen over a lead's own documents. Staff only; nothing here is shared. */
export function LeadDocuments({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  return (
    <LeadDocsContext.Provider value={true}>
      <DocsTab projectId={leadId} isCustomer={false} canEdit={canEdit} />
    </LeadDocsContext.Provider>
  );
}
