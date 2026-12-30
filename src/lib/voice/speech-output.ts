/** Prepares assistant messages for the browser's reading voice. */
const MAX_CHUNK_CHARS = 180;

/** Leaves only what should be said aloud: no markdown, links, emoji or decorative symbols. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(?:[-*•]|#{1,6})\s+/gm, "")
    .replace(
      /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\p{Cf}|\ufe0f/gu,
      "",
    )
    .replace(/[*_~`#|<>{}[\]\\^=•·→←✓✔]+/g, " ")
    .replace(/([^\s.!?:,;])[ \t]*\n+/g, "$1. ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Chrome stops reading after about 15 seconds of one utterance, so long text is read in parts. */
export function splitForSpeech(text: string, max = MAX_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = "";
  const add = (piece: string) => {
    if (current && current.length + piece.length + 1 > max) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current} ${piece}` : piece;
  };
  // A sentence ends at punctuation followed by a space, so "3.5" and email addresses stay whole.
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (sentence.length <= max) {
      add(sentence);
      continue;
    }
    for (const word of sentence.split(/\s+/)) {
      for (let start = 0; start < word.length; start += max) add(word.slice(start, start + max));
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

type Voice = Pick<SpeechSynthesisVoice, "lang" | "default" | "localService">;

/** Prefers the browser's default voice, then one that works on the device. */
export function pickVoice<T extends Voice>(voices: T[], language: "he" | "en"): T | undefined {
  // Older Android versions call Hebrew "iw" and write "iw_IL".
  const codes = language === "he" ? ["he", "iw"] : ["en"];
  const score = (voice: T) => (voice.default ? 2 : 0) + (voice.localService ? 1 : 0);
  return voices
    .filter((voice) => codes.includes(voice.lang.toLowerCase().split(/[-_]/)[0] ?? ""))
    .sort((a, b) => score(b) - score(a))[0];
}
