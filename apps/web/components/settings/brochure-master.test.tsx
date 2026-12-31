import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BrochureMasterEditor } from './brochure-master';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/client', () => ({ api }));
vi.mock('@/lib/api/whatsapp', () => ({ useWhatsappTemplates: () => ({ data: [] }) }));

it('duplicates an existing brochure and saves shared links without saving signed URLs', async () => {
  const entry = {
    id: '11111111-2222-4333-8444-555555555555',
    title: 'Kitchen',
    description: 'Hi {{customer_name}}',
    files: [{ name: 'Cover', kind: 'IMAGE', publicId: 'cover', bytes: 100 }],
    active: true,
  };
  api.mockResolvedValue({
    revision: 1,
    entries: [entry],
    templateId: '',
    links: {},
    urls: { cover: 'temporary' },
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
