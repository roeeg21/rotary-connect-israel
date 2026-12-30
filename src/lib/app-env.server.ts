/** Small, dependency-free helpers for server configuration. Never log values from here. */
import { createHmac, hkdfSync } from "node:crypto";

/** Local-only conveniences (such as printing sign-in codes) need this explicit opt-in. */
export function isLocalEnvironment(): boolean {
  return process.env["APP_ENV"] === "local" && !process.env["VERCEL"];
}

export function envNumber(name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const raw = process.env[name];
  const value = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
}

let cachedKey: { source: string; key: Buffer } | undefined;

/**
 * Key for hashing short-lived codes and client addresses. APP_SECRET is preferred; without it the
 * key is derived from the database address, which is already secret and the same on every server.
 */
function appKey(): Buffer {
  const source = process.env["APP_SECRET"] || process.env["MONGODB_URI"];
  if (!source) throw new Error("APP_SECRET or MONGODB_URI must be set");
  if (cachedKey?.source !== source) {
    const key = Buffer.from(hkdfSync("sha256", source, "rotary-connect", "app-key-v1", 32));
    cachedKey = { source, key };
  }
  return cachedKey.key;
}

export function keyedHash(purpose: string, value: string): string {
  return createHmac("sha256", appKey()).update(`${purpose}\0${value}`).digest("hex");
}
