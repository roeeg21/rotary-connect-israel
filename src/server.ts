import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { errorResponse, PublicError, readBody } from "./lib/http.server";
import { withSecurityHeaders } from "./lib/security-headers";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

const MAX_SERVER_FUNCTION_BYTES = 512_000;

/**
 * Server functions read their whole body into memory before any of our checks run. Only the /api
 * routes, which set their own limits, are exempt: the router also accepts encoded spellings of a
 * path, such as /%5FserverFn, so naming the limited path would leave a way around.
 */
async function limitBody(request: Request): Promise<Request> {
  if (!request.body || new URL(request.url).pathname.startsWith("/api/")) return request;
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) <= MAX_SERVER_FUNCTION_BYTES) return request;
  // Too large, or no declared size: this throws once too much has really arrived.
  const body = await readBody(request, MAX_SERVER_FUNCTION_BYTES);
  const limited = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body,
  });
  // The server adds the visitor's address to its own request object; rate limits need it.
  const { ip } = request as Request & { ip?: string };
  if (ip) Object.defineProperty(limited, "ip", { value: ip });
  return limited;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(await limitBody(request), env, ctx);
      return withSecurityHeaders(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      if (error instanceof PublicError) {
        return withSecurityHeaders(request, errorResponse(error, "request"));
      }
      console.error(error);
      return withSecurityHeaders(
        request,
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
