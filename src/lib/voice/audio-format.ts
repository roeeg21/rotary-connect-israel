/** Which recordings the server accepts, decided by the declared type and the file's first bytes. */
export type AudioFormat = "webm" | "ogg" | "mp4" | "wav" | "mp3";

const TYPES: Record<string, AudioFormat> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/m4a": "mp4",
  "audio/x-m4a": "mp4",
  "audio/wav": "wav",
  "audio/wave": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
};

export function formatFromContentType(contentType: string | null): AudioFormat | undefined {
  const type = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  return Object.hasOwn(TYPES, type) ? TYPES[type] : undefined;
}

export function formatFromSignature(bytes: Uint8Array): AudioFormat | undefined {
  if (bytes.length < 12) return undefined;
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  const [first = 0, second = 0, third = 0, fourth = 0] = bytes;
  if (first === 0x1a && second === 0x45 && third === 0xdf && fourth === 0xa3) return "webm";
  if (ascii(0, 4) === "OggS") return "ogg";
  if (ascii(4, 8) === "ftyp") return "mp4";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  // An ID3 tag, or an MPEG frame header. The layer bits are zero in AAC, which is not accepted.
  if (ascii(0, 3) === "ID3") return "mp3";
  if (first === 0xff && (second & 0xe0) === 0xe0 && (second & 0x06) !== 0) return "mp3";
  return undefined;
}

/** Recording formats browsers can produce, best first. */
const RECORDING_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export function pickRecordingType(isSupported: (type: string) => boolean): string | undefined {
  return RECORDING_TYPES.find(isSupported);
}
