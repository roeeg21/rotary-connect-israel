/**
 * Someone registering has no account yet, so a random secret in an HttpOnly cookie proves which
 * browser an unfinished registration belongs to. Every draft, chat, verified email and photo is
 * stored under the hash of that secret, and is only ever looked up together with it.
 */
import { getRequest } from "@tanstack/react-start/server";
import { hashToken, newToken, readTokenCookie, writeTokenCookie } from "./cookies.server";

const COOKIE = "rc_registration";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const issued = new WeakMap<Request, string>();

export function findRegistrationOwner(): string | undefined {
  const token = readTokenCookie(COOKIE);
  return token && hashToken(token);
}

export function requireRegistrationOwner(): string {
  const request = getRequest();
  // A first visit has no cookie yet. Every call in that request must get the same new secret,
  // otherwise records would be saved under one the browser never receives.
  const token = readTokenCookie(COOKIE) ?? issued.get(request) ?? newToken();
  issued.set(request, token);
  // Written on every use so an active registration does not expire midway.
  writeTokenCookie(COOKIE, token, MAX_AGE_SECONDS);
  return hashToken(token);
}

/** A finished registration must not be reachable from the old secret (shared computers). */
export function rotateRegistrationOwner(): void {
  writeTokenCookie(COOKIE, newToken(), MAX_AGE_SECONDS);
}
