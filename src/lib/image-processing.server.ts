/**
 * Turns an uploaded file nobody should trust into a small, clean picture. Only the pixels survive:
 * the original bytes, location, camera details and anything hidden in the file are thrown away.
 * Nothing here looks at who or what is in the picture.
 */
import { envNumber } from "./app-env.server";
import { PublicError } from "./http.server";
import { MIN_PHOTO_SIDE } from "./photo-shared";

export type ImageType = "image/jpeg" | "image/png" | "image/webp";
export type ProcessedImage = {
  bytes: Uint8Array;
  contentType: "image/webp";
  width: number;
  height: number;
};

const MAX_INPUT_PIXELS = 40_000_000;
const OUTPUT_SIDE = 800;
const MAX_OUTPUT_BYTES = 400_000;
/** Only unusually noisy pictures need the lower steps to fit. */
const QUALITY_STEPS = [82, 70, 55, 40];
const MAX_WAITING = 8;

const unsupported = () =>
  new PublicError("photo_unsupported", "Please choose a JPEG, PNG or WebP photo.", 415);
const unreadable = () => new PublicError("photo_unreadable", "This photo could not be read.", 422);

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);
const text = (bytes: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...bytes.subarray(offset, offset + length));

export function detectImageType(bytes: Uint8Array): ImageType | undefined {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") return "image/webp";
  return undefined;
}

/** sharp reads only the first frame of an animated PNG and does not say that there are more. */
function isAnimated(bytes: Uint8Array, type: ImageType): boolean {
  if (type === "image/webp") return text(bytes, 12, 4) === "VP8X" && ((bytes[20] ?? 0) & 2) !== 0;
  if (type !== "image/png") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 8 <= bytes.length; offset += view.getUint32(offset) + 12) {
    const chunk = text(bytes, offset + 4, 4);
    if (chunk === "acTL") return true;
    if (chunk === "IDAT") return false;
  }
  return false;
}

let active = 0;
const waiting: (() => void)[] = [];

/** Decoding needs a lot of memory, so only a few photos are handled at once. */
async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active >= envNumber("PHOTO_CONCURRENCY", 2, 1, 16)) {
    if (waiting.length >= MAX_WAITING) {
      throw new PublicError(
        "busy",
        "Too many photos right now. Please try again shortly.",
        503,
        10,
      );
    }
    // The finishing job hands its slot over, so `active` does not change.
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    active++;
  }
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

async function loadSharp() {
  const { default: sharp } = await import("sharp");
  // Its cache would keep people's photos in memory after the request.
  sharp.cache(false);
  return sharp;
}

/** Declared is the Content-Type the sender claimed; it must match what the bytes really are. */
export async function processPhoto(
  bytes: Uint8Array,
  declared: string | null,
): Promise<ProcessedImage> {
  const type = detectImageType(bytes);
  const claimed = declared?.split(";")[0]?.trim().toLowerCase().replace("image/jpg", "image/jpeg");
  if (!type || claimed !== type) throw unsupported();
  if (isAnimated(bytes, type)) {
    throw new PublicError("photo_animated", "Please choose a photo that does not move.", 415);
  }

  return withSlot(async () => {
    // Outside the try: a missing library is our fault, not a problem with the photo.
    const sharp = await loadSharp();
    try {
      const image = sharp(bytes, {
        failOn: "warning",
        limitInputPixels: MAX_INPUT_PIXELS,
        autoOrient: true,
      });
      const { format, width, height, pages } = await image.metadata();
      if (`image/${format}` !== type || (pages ?? 1) > 1) throw unsupported();
      if (Math.min(width, height) < MIN_PHOTO_SIDE) {
        throw new PublicError("photo_too_small", "This photo is too small.", 422);
      }
      const { data, info } = await image
        .timeout({ seconds: envNumber("PHOTO_TIMEOUT_SECONDS", 10, 1, 60) })
        .resize(OUTPUT_SIDE, OUTPUT_SIDE, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .toColourspace("srgb")
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const raw = { width: info.width, height: info.height, channels: info.channels };
      for (const quality of QUALITY_STEPS) {
        const output = await sharp(data, { raw }).webp({ quality }).toBuffer();
        if (output.byteLength <= MAX_OUTPUT_BYTES) {
          return {
            bytes: output,
            contentType: "image/webp",
            width: info.width,
            height: info.height,
          };
        }
      }
      throw new PublicError("too_large", "This photo is too detailed to save.", 413);
    } catch (error) {
      if (error instanceof PublicError) throw error;
      // The library's own messages describe our internals, so they stop here.
      if (error instanceof Error && /pixel limit/i.test(error.message)) {
        throw new PublicError("photo_too_many_pixels", "This photo is too large.", 413);
      }
      throw unreadable();
    }
  });
}
