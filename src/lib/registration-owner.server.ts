/**
 * Someone registering has no account yet, so a random secret in an HttpOnly cookie proves which
 * browser an unfinished registration belongs to. Every draft, chat, verified email and photo is
 * stored under the hash of that secret, and is only ever looked up together with it.
 */
import { hashToken, newToken, readTokenCookie, writeTokenCookie } from "./cookies.server";

const COOKIE = "rc_registration";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function findRegistrationOwner(): string | undefined {
  const token = readTokenCookie(COOKIE);
  return token && hashToken(token);
}

export function requireRegistrationOwner(): string {
  const token = readTokenCookie(COOKIE) ?? newToken();
  // Written on every use so an active registration does not expire midway.
  writeTokenCookie(COOKIE, token, MAX_AGE_SECONDS);
  return hashToken(token);
}

/** A finished registration must not be reachable from the old secret (shared computers). */
export function rotateRegistrationOwner(): void {
  writeTokenCookie(COOKIE, newToken(), MAX_AGE_SECONDS);
}
