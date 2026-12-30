/** Password hashing with scrypt. */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import { MIN_PASSWORD_LENGTH } from "./auth-shared";

const scryptAsync = promisify<string, Buffer, number, ScryptOptions, Buffer>(scrypt);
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

/**
 * The first version of the site let anyone set a password for any email address, so passwords it
 * stored prove nothing and never work. Those people sign in with an emailed code instead.
 */
export const isTrustedHash = (stored: string | undefined): stored is string =>
  !!stored?.startsWith("scrypt$");

export async function checkPassword(
  password: string,
  stored: string,
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (password.length > MAX_PASSWORD_LENGTH) return { valid: false, needsUpgrade: false };
  if (isTrustedHash(stored)) {
    const [, N, r, p, salt, hash] = stored.split("$");
    const cost = { N: Number(N), r: Number(r), p: Number(p) };
    const actual = await derive(password, Buffer.from(salt!, "base64"), cost);
    const valid = equal(actual, Buffer.from(hash!, "base64"));
    return { valid, needsUpgrade: valid && (cost.N !== COST.N || cost.p !== COST.p) };
  }
  return { valid: false, needsUpgrade: false };
}

let decoy: Promise<string> | undefined;
/** Spends the same time when there is no account, so timing does not reveal who is registered. */
export async function checkAgainstDecoy(password: string): Promise<void> {
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  await checkPassword(password, await decoy);
}
