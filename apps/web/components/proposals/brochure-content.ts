/** Keep prose and line breaks intact. Never interpret user input as HTML. */
export function brochureParts(text: string) {
  return text.split(/(https:\/\/[^\s<>"']+[^\s<>"'.,;:!?)])/gi).map((part, i) => {
    if (i % 2) {
      try {
        const url = new URL(part);
        if (!url.username && !url.password && url.protocol === 'https:') {
          return { text: part, href: url.href };
        }
      } catch {
        // Invalid URLs remain plain text.
      }
    }
    return { text: part, href: null };
  });
}
