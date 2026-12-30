/** Text handling shared by browser speech recognition and server transcription. */
export const MAX_TRANSCRIPT_CHARS = 5000;

/** Removes control, invisible and text-direction characters, tidies spaces and caps the length. */
export function cleanTranscript(text: string): string {
  const cleaned = text
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "")
    .trim();
  return Array.from(cleaned).slice(0, MAX_TRANSCRIPT_CHARS).join("").trim();
}

export function joinText(...parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * Joins recognised segments. Chrome on Android repeats everything said so far in each new segment
 * instead of adding to it, so there a segment that continues the previous one replaces it.
 */
export function joinSegments(segments: string[], cumulative: boolean): string {
  const kept: string[] = [];
  for (const segment of segments.map((item) => item.trim()).filter(Boolean)) {
    const previous = kept.at(-1);
    if (cumulative && previous && `${segment} `.startsWith(`${previous} `)) kept.pop();
    kept.push(segment);
  }
  return kept.join(" ");
}
