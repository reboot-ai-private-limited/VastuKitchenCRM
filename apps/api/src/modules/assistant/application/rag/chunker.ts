import { createHash } from 'node:crypto';

const OTP_PATTERN = /\b(?:otp|verification\s+code|login\s+code|one[-\s]?time\s+code)\b.*\b\d{4,8}\b|\b\d{4,8}\b.*\b(?:otp|verification\s+code|login\s+code)\b/i;
const MONEY_HINT_PATTERN = /(?:₹|\brs\.?\s*\d|\binr\s*\d|\blakh|\bcrore)/i;

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function looksLikeOtpText(text: string): boolean {
  return OTP_PATTERN.test(text);
}

export function detectsMoneyText(text: string): boolean {
  return MONEY_HINT_PATTERN.test(text);
}

export interface ChunkedSegment {
  text: string;
  contentHash: string;
  containsMoney: boolean;
}

export function chunkDocument(input: {
  header: string;
  body: string;
  maxChars?: number;
  overlapChars?: number;
  containsMoney?: boolean;
}): ChunkedSegment[] {
  const cleanBody = input.body.trim();
  if (!cleanBody) return [];

  const maxChars = input.maxChars ?? 1600;
  const overlapChars = input.overlapChars ?? 180;
  const segments: string[] = [];

  if (cleanBody.length <= maxChars) {
    segments.push(cleanBody);
  } else {
    let start = 0;
    while (start < cleanBody.length) {
      let end = Math.min(cleanBody.length, start + maxChars);
      if (end < cleanBody.length) {
        const breakAt = cleanBody.lastIndexOf('\n', end);
        const spaceAt = cleanBody.lastIndexOf(' ', end);
        if (breakAt > start + maxChars / 2) end = breakAt;
        else if (spaceAt > start + maxChars / 2) end = spaceAt;
      }
      segments.push(cleanBody.slice(start, end).trim());
      if (end >= cleanBody.length) break;
      start = Math.max(start + 1, end - overlapChars);
    }
  }

  return segments.filter(Boolean).map((seg) => {
    const fullText = `[${input.header.trim()}]\n${seg}`;
    return {
      text: fullText,
      contentHash: sha256Hex(fullText),
      containsMoney: Boolean(input.containsMoney || detectsMoneyText(fullText)),
    };
  });
}
