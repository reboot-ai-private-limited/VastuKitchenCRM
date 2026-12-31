import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { BrochureMasterEditor } from './brochure-master';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/client', async (original) => ({
  ...(await original<typeof import('@/lib/api/client')>()),
  api,
}));
vi.mock('@/lib/api/whatsapp', () => ({ useWhatsappTemplates: () => ({ data: [] }) }));

it('duplicates an existing brochure and saves shared links without saving signed URLs', async () => {
  const entry = {
    id: '11111111-2222-4333-8444-555555555555',
    title: 'Kitchen',
    description: 'Hi {{customer_name}}',
    files: [
      {
        name: 'Cover',
        kind: 'IMAGE',
        publicId: 'Vaastu/brochure-master/catalog-l-shaped-modular-kitchen.webp',
        bytes: 100,
      },
    ],
    active: true,
  };
  api.mockResolvedValue({
    revision: 1,
    entries: [entry],
    templateId: '',
    links: {},
    urls: { 'Vaastu/brochure-master/catalog-l-shaped-modular-kitchen.webp': 'temporary' },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BrochureMasterEditor />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Kitchen'));
  fireEvent.click(screen.getByText('Duplicate'));
  fireEvent.change(screen.getByLabelText('Brochure title'), { target: { value: 'Storage' } });
  fireEvent.change(screen.getByLabelText('Website'), { target: { value: 'example.org' } });
  fireEvent.click(screen.getByText('Add video'));
  fireEvent.change(screen.getByLabelText('Video 1 label'), { target: { value: 'Tour' } });
  fireEvent.change(screen.getByLabelText('Video 1 URL'), {
    target: { value: 'https://youtu.be/12345_abc-D' },
  });
  fireEvent.click(screen.getByText('Preview brochure'));
  expect(await screen.findByTitle('Tour')).toBeDefined();
  expect(screen.getByAltText('Cover').getAttribute('src')).toBe(
    '/images/modular-kitchen/l-shaped-modular-kitchen.webp',
  );
  expect(api.mock.calls.some(([, opts]) => opts.method === 'PUT')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByText('Save Brochure Master'));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      '/proposals/brochure-master',
      expect.objectContaining({ method: 'PUT' }),
    ),
  );
  const saved = api.mock.calls.find(([, opts]) => opts.method === 'PUT')![1].body;
  expect(saved.links.Website).toBe('example.org');
  expect(saved.entries[0]).toEqual(entry);
  expect(saved.entries[1]).toMatchObject({ title: 'Storage', files: entry.files });
  expect(saved.entries[1].id).not.toBe(entry.id);
  expect(saved.urls).toBeUndefined();
});

it('shows the API error and reloads the master on retry', async () => {
  api
    .mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'Proposal not found.'))
    .mockResolvedValueOnce({ revision: 0, templateId: '', links: {}, entries: [], urls: {} });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <BrochureMasterEditor />
    </QueryClientProvider>,
  );
  expect(await view.findByText('Proposal not found.')).toBeDefined();
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(view.queryByText('Proposal not found.')).toBeNull());
  expect(client.getQueryData(['brochure-master'])).toMatchObject({ revision: 0 });
});
