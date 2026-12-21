import { redirect } from 'next/navigation';

const PAGE: Record<string, string> = { receipts: 'receipts', internal: 'moves' };

export default async function Moved({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect(`/warehouse/${PAGE[tab ?? ''] ?? 'deliveries'}`);
}
