/** Browser side of profile photos: opening a file, cutting it to a square and sending it. */
import { cropSide, type Crop, type Size } from "./photo-crop";
import { MIN_PHOTO_SIDE, type PhotoTarget, type SavedPhoto } from "./photo-shared";

/** A failure with a code the page can translate. */
export class PhotoError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PhotoError";
  }
}

const UPLOAD_SIDE = 1024;
/** Enough for a sharp crop, small enough for the canvas limits of phones. */
const WORK_SIDE = 2048;
const MAX_FILE_BYTES = 40_000_000;

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d");
  if (!context) throw new PhotoError("photo_unreadable");
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

/** Copies a picture to a canvas of a manageable size, on white in case it is see-through. */
export function toCanvas(source: CanvasImageSource, { width, height }: Size): HTMLCanvasElement {
  const short = Math.min(width, height);
  if (short < MIN_PHOTO_SIDE) throw new PhotoError("photo_too_small");
  // A very long picture keeps enough height for the crop.
  const scale = Math.min(1, Math.max(WORK_SIDE / Math.max(width, height), UPLOAD_SIDE / short));
  const { canvas, context } = newCanvas(width * scale, height * scale);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Anything this browser can show works, including HEIC on Apple devices. It leaves as JPEG. */
export async function openPhoto(file: File): Promise<HTMLCanvasElement> {
  if (file.type === "image/svg+xml" || (file.type && !file.type.startsWith("image/"))) {
    throw new PhotoError("photo_unsupported");
  }
  if (file.size > MAX_FILE_BYTES) throw new PhotoError("too_large");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new PhotoError(/hei[cf]/i.test(file.type + file.name) ? "heic" : "photo_unreadable");
    });
    return toCanvas(image, { width: image.naturalWidth, height: image.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function turnClockwise(source: HTMLCanvasElement): HTMLCanvasElement {
  const { canvas, context } = newCanvas(source.height, source.width);
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(source, 0, 0);
  return canvas;
}

export function drawCrop(target: HTMLCanvasElement, source: HTMLCanvasElement, crop: Crop): void {
  const context = target.getContext("2d");
  if (!context) return;
  const side = cropSide(source, crop.zoom);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    source,
    crop.centerX - side / 2,
    crop.centerY - side / 2,
    side,
    side,
    0,
    0,
    target.width,
    target.height,
  );
}

export async function cropToJpeg(source: HTMLCanvasElement, crop: Crop): Promise<Blob> {
  const side = Math.min(UPLOAD_SIDE, Math.max(MIN_PHOTO_SIDE, cropSide(source, crop.zoom)));
  const { canvas } = newCanvas(side, side);
  drawCrop(canvas, source, crop);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.88),
  );
  if (!blob) throw new PhotoError("photo_unreadable");
  return blob;
}

const endpoint = (path: string, target: PhotoTarget) => `/api/photos${path}?target=${target}`;

async function callMine(target: PhotoTarget, init: RequestInit): Promise<string | null> {
  const response = await fetch(endpoint("/mine", target), init).catch(() => null);
  if (!response) throw new PhotoError("network");
  const body = (await response.json().catch(() => ({}))) as { url?: string | null; code?: string };
  if (!response.ok) throw new PhotoError(body.code ?? "server_error");
  return body.url ?? null;
}

export const loadCurrentPhoto = (target: PhotoTarget, signal: AbortSignal) =>
  callMine(target, { signal });
export const removePhoto = (target: PhotoTarget) => callMine(target, { method: "DELETE" });

/** XMLHttpRequest, because fetch cannot report how much was sent. */
export function uploadPhoto(
  photo: Blob,
  target: PhotoTarget,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = (code: string) => () => reject(new PhotoError(code));
    request.open("POST", endpoint("", target));
    request.setRequestHeader("Content-Type", "image/jpeg");
    request.responseType = "json";
    request.timeout = 60_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = fail("network");
    request.ontimeout = fail("network");
    request.onabort = fail("aborted");
    request.onload = () => {
      const body = request.response as (Partial<SavedPhoto> & { code?: string }) | null;
      if (request.status !== 200 || !body?.url) {
        return fail(body?.code ?? (request.status === 413 ? "too_large" : "server_error"))();
      }
      if (body.savedTo !== target) {
        // The sign-in ended, so the photo was stored for a registration. Do not leave it behind.
        removePhoto("registration").catch(() => {});
        return fail("signed_out")();
      }
      resolve(body.url);
    };
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(photo);
  });
}
