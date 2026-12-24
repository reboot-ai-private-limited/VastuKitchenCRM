import type { GeneratedAiImageDto } from '@vastu/contracts';

export interface ImageGenerator {
  readonly model: string;
  generate(prompt: string, references: GeneratedAiImageDto[]): Promise<GeneratedAiImageDto>;
}
