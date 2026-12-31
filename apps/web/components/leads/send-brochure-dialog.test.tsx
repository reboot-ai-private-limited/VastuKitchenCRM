import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { LeadDto } from '@vastu/contracts';
import { expect, it, vi } from 'vitest';
import { SendBrochureDialog } from './send-brochure-dialog';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/client', () => ({ api, ApiError: Error }));
vi.mock('@/lib/api/whatsapp', () => ({ useWhatsappTemplates: () => ({ data: [] }) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { name: 'Alex' } }) }));

it('opens wa.me without an approved template and never invokes the WA API', async () => {
  const popup = vi.spyOn(window, 'open').mockReturnValue(null);
  const publicUrl = 'https://crm.vaastukitchen.com/p/test-link';
  api.mockImplementation(async (path: string) => {
    if (path === '/proposals/brochure-master')
      return {
        entries: [
          {
            id: 'master',
            active: true,
            title: 'Kitchen',
            description: 'Our work',
            files: [{ name: 'Cover', kind: 'IMAGE', publicId: 'pic' }],
          },
        ],
        templateId: '',
        revision: 1,
        links: {},
        urls: { pic: 'https://example.org/pic.webp' },
      };
    if (path === '/proposals') return { id: 'draft' };
    if (path === '/proposals/draft/send') return { publicUrl };
    throw Error('Unexpected call');
  });
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SendBrochureDialog
          open
          lead={{ id: 'lead', name: 'Test Customer', phone: '9876543210' } as LeadDto}
          onOpenChange={() => {}}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Kitchen');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      (screen.getByRole('button', { name: 'Send via WA API' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    const link = await screen.findByRole('link', { name: 'Open WhatsApp' });
    const url = new URL((link as HTMLAnchorElement).href);
    expect(url.origin + url.pathname).toBe('https://wa.me/919876543210');
    expect(url.searchParams.get('text')).toContain(publicUrl);
    expect(api.mock.calls.some(([path]) => path.endsWith('/send-whatsapp'))).toBe(false);
  } finally {
    popup.mockRestore();
  }
});
