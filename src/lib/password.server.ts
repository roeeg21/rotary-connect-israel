/** Password hashing. New hashes use scrypt; the two older formats still verify and are upgraded. */
import {
  createHash,
  pbkdf2,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify<string, Buffer, number, ScryptOptions, Buffer>(scrypt);
const pbkdf2Async = promisify(pbkdf2);

import { MIN_PASSWORD_LENGTH } from "./auth-shared";
export const MAX_PASSWORD_LENGTH = 128;
const COST = { N: 2 ** 15, r: 8, p: 3 };
const COMMON = new Set(
  "password password1 password123 12345678 123456789 1234567890 qwertyui qwerty123 11111111 00000000 iloveyou rotary123 rotary2490 abcd1234 abc12345".split(
    " ",
  ),
);

export type PasswordProblem = "too_short" | "too_long" | "too_common";
export function passwordProblem(password: string): PasswordProblem | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return "too_short";
  if (password.length > MAX_PASSWORD_LENGTH) return "too_long";
  if (COMMON.has(password.toLowerCase()) || new Set(password).size < 3) return "too_common";
  return undefined;
}

const derive = (password: string, salt: Buffer, { N, r, p }: typeof COST) =>
  scryptAsync(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 256 * N * r });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export async function checkPassword(
  password: string,
  stored: string,
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (password.length > MAX_PASSWORD_LENGTH) return { valid: false, needsUpgrade: false };
  if (stored.startsWith("scrypt$")) {
    const [, N, r, p, salt, hash] = stored.split("$");
    const cost = { N: Number(N), r: Number(r), p: Number(p) };
    const actual = await derive(password, Buffer.from(salt!, "base64"), cost);
    const valid = equal(actual, Buffer.from(hash!, "base64"));
    return { valid, needsUpgrade: valid && (cost.N !== COST.N || cost.p !== COST.p) };
  }
  // Unsalted SHA-256, written by the first version of password sign-in.
  if (/^[0-9a-f]{64}$/.test(stored)) {
    const actual = createHash("sha256").update(password).digest();
    const valid = equal(actual, Buffer.from(stored, "hex"));
    return { valid, needsUpgrade: valid };
  }
  // PBKDF2 (16-byte salt followed by the hash), written by the registration form.
  const combined = Buffer.from(stored, "base64");
  if (combined.length !== 48) return { valid: false, needsUpgrade: false };
  const actual = await pbkdf2Async(password, combined.subarray(0, 16), 100_000, 32, "sha256");
  const valid = equal(actual, combined.subarray(16));
  return { valid, needsUpgrade: valid };
}

let decoy: Promise<string> | undefined;
/** Spends the same time when there is no account, so timing does not reveal who is registered. */
export async function checkAgainstDecoy(password: string): Promise<void> {
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  await checkPassword(password, await decoy);
}
