'use client';

import { useLead } from '@/lib/api/leads';
import { formatPhone } from '@/lib/leads';
import { OpenWhatsappChatButton } from './open-chat-button';

/** A number with the button that opens its own chat. */
export function NumberWithChat({ phone, name }: { phone: string; name: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {formatPhone(phone)}
      <OpenWhatsappChatButton phone={phone} name={name} size="sm" />
    </span>
  );
}

/** A customer's numbers live on their lead; the main one is already in the header. */
export function LeadOtherNumbers({
  leadId,
  name,
  loginNumbers = [],
}: {
  leadId: string;
  name: string;
  loginNumbers?: string[];
}) {
  const { data: lead } = useLead(leadId);
  if (!lead) return null;
  const onLead = [
    ...(lead.altPhone ? [{ label: 'Alternate', phone: lead.altPhone }] : []),
    ...(lead.otherPhones ?? []),
  ];
  const numbers = [
    ...onLead,
    ...loginNumbers
      .filter((p) => p !== lead.phone && !onLead.some((n) => n.phone === p))
      .map((phone) => ({ label: 'Login number', phone })),
  ];
  if (numbers.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm">
      {numbers.map((n) => (
        <li key={n.phone} className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{n.label}</span>
          <NumberWithChat phone={n.phone} name={name} />
        </li>
      ))}
    </ul>
  );
}
