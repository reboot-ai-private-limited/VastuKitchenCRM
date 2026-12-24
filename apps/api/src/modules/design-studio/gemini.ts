import type { GeneratedAiImageDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';

export interface ImageGenerator {
  readonly model: string;
  generate(prompt: string, references: GeneratedAiImageDto[]): Promise<GeneratedAiImageDto>;
}

interface GeminiResponse {
  error?: { message?: string };
  candidates?: {
    content?: { parts?: { thought?: boolean; inlineData?: { mimeType: string; data: string } }[] };
  }[];
}

const TIMEOUT_MS = 120_000;

export class GeminiImageGenerator implements ImageGenerator {
  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async generate(prompt: string, references: GeneratedAiImageDto[]): Promise<GeneratedAiImageDto> {
    let res: Response;
    let body: GeminiResponse;
    try {
      res = await this.fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
        {
          method: 'POST',
          headers: { 'x-goog-api-key': this.apiKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: prompt }, ...references.map((r) => ({ inlineData: r }))],
              },
            ],
            generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '4:3' } },
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      body = (await res.json()) as GeminiResponse;
    } catch (cause) {
      throw AppError.unavailable('The design service did not answer. Try again.', undefined, cause);
    }
    if (res.status === 429)
      throw AppError.unavailable(
        'The design service quota is used up. Check that billing is on for the Gemini key.',
        body.error?.message,
      );
    if (!res.ok)
      throw AppError.unavailable('The design service refused the request.', body.error?.message);
    const image = body.candidates?.[0]?.content?.parts?.find((p) => p.inlineData && !p.thought);
    if (!image?.inlineData)
      throw AppError.unavailable('No picture came back. Change the notes or images and try again.');
    return { mimeType: image.inlineData.mimeType, data: image.inlineData.data };
  }
}
