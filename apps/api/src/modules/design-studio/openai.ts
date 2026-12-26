import type { GeneratedAiImageDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { ImageGenerator } from './generator.js';

interface OpenAiImageResponse {
  error?: { message?: string; code?: string };
  data?: { b64_json?: string }[];
}

const TIMEOUT_MS = 170_000;
const SETTINGS = { size: '1536x1024', quality: 'medium', output_format: 'jpeg' };

export class OpenAiImageGenerator implements ImageGenerator {
  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly baseUrl = 'https://api.openai.com/v1',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** With pictures this is an edit (multipart); with words only, a generation (JSON). */
  private request(prompt: string, references: GeneratedAiImageDto[]) {
    const fields = { model: this.model, prompt, ...SETTINGS };
    const headers: Record<string, string> = { authorization: `Bearer ${this.apiKey}` };
    if (references.length === 0) {
      headers['content-type'] = 'application/json';
      return { path: 'generations', headers, body: JSON.stringify(fields) };
    }
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    references.forEach((r, i) => {
      const bytes = new Uint8Array(Buffer.from(r.data, 'base64'));
      const name = `reference-${i}.${r.mimeType.split('/')[1]}`;
      form.append('image[]', new Blob([bytes], { type: r.mimeType }), name);
    });
    return { path: 'edits', headers, body: form };
  }

  async generate(prompt: string, references: GeneratedAiImageDto[]): Promise<GeneratedAiImageDto> {
    const { path, headers, body } = this.request(prompt, references);
    let res: Response;
    let json: OpenAiImageResponse;
    try {
      res = await this.fetchFn(`${this.baseUrl}/images/${path}`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      json = (await res.json()) as OpenAiImageResponse;
    } catch (cause) {
      throw AppError.unavailable('The design service did not answer. Try again.', undefined, cause);
    }
    if (res.status === 429)
      throw AppError.unavailable(
        'OpenAI refused: the account is out of credits or over its rate limit.',
        json.error?.message,
      );
    if (!res.ok)
      throw AppError.unavailable('The design service refused the request.', json.error?.message);
    const data = json.data?.[0]?.b64_json;
    if (!data)
      throw AppError.unavailable('No picture came back. Change the notes or images and try again.');
    return { mimeType: 'image/jpeg', data };
  }
}
