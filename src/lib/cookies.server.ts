import { createHash, randomBytes } from "node:crypto";
import { getCookie, getRequestProtocol, setCookie } from "@tanstack/react-start/server";

const isSecure = () =>
  !!process.env["VERCEL"] || getRequestProtocol({ xForwardedProto: true }) === "https";
/** The __Host- prefix makes browsers refuse the cookie unless it is Secure and host-only. */
const cookieName = (name: string) => (isSecure() ? `__Host-${name}` : name);
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const newToken = () => randomBytes(32).toString("base64url");
/** Tokens are 256-bit random values, so a plain digest is enough; only the digest is stored. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function readTokenCookie(name: string): string | undefined {
  const value = getCookie(cookieName(name));
  return value && TOKEN.test(value) ? value : undefined;
}

export function writeTokenCookie(name: string, token: string, maxAgeSeconds: number): void {
  setCookie(cookieName(name), token, {
    httpOnly: true,
    secure: isSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export const clearTokenCookie = (name: string) => writeTokenCookie(name, "", 0);
