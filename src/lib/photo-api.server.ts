/** Request handling for /api/photos. The rules themselves are in photos.server.ts. */
import { envNumber } from "./app-env.server";
import { assertSameOrigin, errorResponse, readBody } from "./http.server";
import { processPhoto } from "./image-processing.server";
import {
  canSeePhoto,
  currentPhotoUrl,
  photoOwner,
  readPhoto,
  removeCurrentPhoto,
  savePhoto,
} from "./photos.server";
import type { PhotoTarget } from "./photo-shared";
import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";

/** Vercel refuses requests above 4.5 MB before they reach us. */
const maxUploadBytes = () => envNumber("PHOTO_MAX_UPLOAD_BYTES", 4_000_000, 10_000, 25_000_000);
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

const targetOf = (request: Request): PhotoTarget =>
  new URL(request.url).searchParams.get("target") === "account" ? "account" : "registration";

export async function handlePhotoUpload(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    await enforceIpLimit(LIMITS.photoPerIp);
    const owner = await photoOwner(targetOf(request));
    await enforceLimit(LIMITS.photoPerOwner, owner.subject);
    const bytes = await readBody(request, maxUploadBytes());
    const image = await processPhoto(bytes, request.headers.get("content-type"));
    return Response.json(await savePhoto(owner, image), NO_STORE);
  } catch (error) {
    return errorResponse(error, "photo-upload");
  }
}

export async function handleCurrentPhoto(request: Request): Promise<Response> {
  try {
    return Response.json({ url: await currentPhotoUrl(targetOf(request)) }, NO_STORE);
  } catch (error) {
    return errorResponse(error, "photo-current");
  }
}

export async function handlePhotoRemoval(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    await removeCurrentPhoto(targetOf(request));
    return Response.json({ url: null }, NO_STORE);
  } catch (error) {
    return errorResponse(error, "photo-remove");
  }
}

const notFound = () =>
  Response.json(
    { success: false, code: "not_found", error: "Photo not found.", message: "Photo not found." },
    { status: 404, ...NO_STORE },
  );

export async function handlePhotoView(request: Request, id: string): Promise<Response> {
  try {
    if (!(await canSeePhoto(id))) return notFound();
    // A photo never changes under the same id, so the id is a perfect fingerprint.
    const etag = `"${id}"`;
    const headers = {
      ETag: etag,
      "Cache-Control": "private, max-age=300",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline",
    };
    const known = request.headers.get("if-none-match");
    if (known?.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag)) {
      return new Response(null, { status: 304, headers });
    }
    const file = await readPhoto(id);
    if (!file) return notFound();
    return new Response(file.bytes, {
      headers: {
        ...headers,
        "Content-Type": file.contentType,
        "Content-Length": String(file.bytes.byteLength),
      },
    });
  } catch (error) {
    return errorResponse(error, "photo-view");
  }
}
