/** Response headers for every page and API reply. */
const DEV = import.meta.env.DEV;

export function contentSecurityPolicy(nonce: string | undefined): string {
  const scripts = DEV
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : `'self'${nonce ? ` 'nonce-${nonce}'` : ""}`;
  return [
    "default-src 'self'",
    `script-src ${scripts}`,
    // React writes style attributes; those cannot carry a nonce.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    `connect-src 'self'${DEV ? " ws: wss:" : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(DEV ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

const HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // The registration chat needs the microphone and camera on our own pages only.
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export function withSecurityHeaders(request: Request, response: Response): Response {
  // Responses from fetch() and redirects can have read-only headers.
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(HEADERS)) {
    if (!secured.headers.has(name)) secured.headers.set(name, value);
  }
  if (!secured.headers.has("Content-Security-Policy")) {
    secured.headers.set("Content-Security-Policy", contentSecurityPolicy(undefined));
  }
  const url = new URL(request.url);
  if (url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https") {
    secured.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  // API and server-function replies can hold personal details.
  const isPrivate = request.method === "POST" || /^\/(?:api|_serverFn)\//.test(decodePath(url));
  if (isPrivate && !secured.headers.has("Cache-Control")) {
    secured.headers.set("Cache-Control", "no-store");
  }
  return secured;
}

/** The router accepts encoded spellings such as /%5FserverFn too. */
function decodePath({ pathname }: URL): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}
