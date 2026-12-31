import { afterEach, expect, it, vi } from 'vitest';
import { brochureWebp } from './brochure-webp';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('passes WebP, PDF and video through unchanged', async () => {
  for (const type of ['image/webp', 'application/pdf', 'video/mp4']) {
    const file = new File(['content'], 'cover.webp', { type });
    expect(await brochureWebp(file)).toBe(file);
  }
});
it('converts small photos too and refuses silent PNG fallback', async () => {
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:photo', revokeObjectURL });
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 2000;
      naturalHeight = 1500;
      async decode() {}
    },
  );
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  let mime = 'image/webp';
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type, quality) => {
    expect(type).toBe('image/webp');
    expect(quality).toBe(0.94);
    cb(new Blob(['encoded'], { type: mime }));
  });
  const source = new File(['photo'], 'work.jpg', { type: 'image/jpeg' });
  const result = await brochureWebp(source);
  expect(result.name).toBe('work.webp');
  expect(result.type).toBe('image/webp');
  mime = 'image/png';
  await expect(brochureWebp(source)).rejects.toThrow(/WebP/);
  expect(revokeObjectURL).toHaveBeenCalledTimes(2);
});
