/** Shared request handling for JSON endpoints: size limits, origin checks and safe errors. */
import { getRequestIP, getRequestHeader } from "@tanstack/react-start/server";

/** An error whose message is safe to show to the person. */
export class PublicError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "PublicError";
  }
}

/** The mobile app reads `message`; web pages read `error`; `code` is for translation. */
export function errorResponse(error: unknown, context: string): Response {
  if (error instanceof PublicError) {
    return Response.json(
      { success: false, code: error.code, error: error.message, message: error.message },
      {
        status: error.status,
        headers: {
          "Cache-Control": "no-store",
          ...(error.retryAfterSeconds && { "Retry-After": String(error.retryAfterSeconds) }),
        },
      },
    );
  }
  logError(context, error);
  return errorResponse(
    new PublicError("server_error", "Something went wrong. Please try again.", 500),
    context,
  );
}

/** Logs what failed without the message, which can quote people's data or connection strings. */
export function logError(context: string, error: unknown): void {
  const details = error as { name?: string; code?: unknown; status?: unknown } | undefined;
  console.error(`[${context}]`, {
    error: details?.name ?? "UnknownError",
    ...(details?.code !== undefined && { code: String(details.code).slice(0, 60) }),
    ...(typeof details?.status === "number" && { status: details.status }),
  });
}

/** Reads a body while enforcing the limit on real bytes, not on the claimed Content-Length. */
export async function readBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new PublicError("too_large", "The request is too large.", 413);
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readJson(request: Request, maxBytes = 32_000): Promise<unknown> {
  const body = await readBody(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new PublicError("invalid_json", "The request is not valid JSON.");
  }
}

/** Browsers always send Origin on cross-site writes. The mobile app sends none, and has no page to attack. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new PublicError("forbidden", "Request not allowed.", 403);
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string | undefined;
  try {
    originHost = new URL(origin).host;
  } catch {
    /* "null" and malformed origins are rejected below */
  }
  if (!originHost || originHost !== host) {
    throw new PublicError("forbidden", "Request not allowed.", 403);
  }
}

/** Forwarded addresses are believed only behind a proxy that sets them (Vercel, or TRUST_PROXY=1). */
export function clientAddress(): string {
  if (process.env["VERCEL"]) {
    return getRequestHeader("x-real-ip") ?? getRequestHeader("x-vercel-forwarded-for") ?? "unknown";
  }
  return getRequestIP({ xForwardedFor: process.env["TRUST_PROXY"] === "1" }) ?? "unknown";
}
