import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CompleteDesignDialog } from './complete-design-dialog';

const { sign, save } = vi.hoisted(() => ({ sign: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/api/leads', () => ({
  signLeadDesignUpload: sign,
  useCompleteLeadDesign: () => ({ mutate: save, isPending: false }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('uploads a full measurement batch to separate keys and retries only the failed photo', async () => {
  let issued = 0;
  let active = 0;
  let peak = 0;
  const sent: string[] = [];
  sign.mockImplementation(async () => {
    const key = 'photo-' + ++issued;
    return { fields: { key }, publicId: key, fileField: 'file', url: '/upload' };
  });
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL() {
        return 'blob:preview';
      }
    },
  );
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      upload = {};
      status = 204;
      onload = () => {};
      open() {}
      send(form: FormData) {
        const key = String(form.get('key'));
        sent.push((form.get('file') as File).name);
        peak = Math.max(peak, ++active);
        setTimeout(() => {
          active--;
          if (key === 'photo-4') this.status = 503;
          this.onload();
        }, 1);
      }
    },
  );
  render(
    <CompleteDesignDialog
      leadId="lead"
      kind="MEASUREMENT"
      canFinal={false}
      open
      onOpenChange={vi.fn()}
    />,
  );
  const files = Array.from(
    { length: 20 },
    (_, n) => new File(['photo'], n + '.jpg', { type: 'image/jpeg' }),
  );
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files } });
  const retry = await screen.findByRole('button', { name: /Retry failed uploads/ });
  await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
  const submit = document.querySelector<HTMLButtonElement>('button[type=submit]')!;
  expect(submit.disabled).toBe(true);
  expect(peak).toBe(3);
  fireEvent.click(retry);
  await waitFor(() => expect(submit.disabled).toBe(false));
  fireEvent.click(submit);
  expect(sent).toEqual([...files.map((f) => f.name), '3.jpg']);
  expect(save).toHaveBeenCalledOnce();
  const media = save.mock.calls[0]![0].media as { publicId: string }[];
  expect(media.map((m) => m.publicId)).toEqual(
    files.map((_, i) => (i === 3 ? 'photo-21' : 'photo-' + (i + 1))),
  );
});
