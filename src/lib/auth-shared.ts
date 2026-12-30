/** Sign-in rules used by both the pages and the server. */
export const CODE_LENGTH = 6;
export const MIN_PASSWORD_LENGTH = 8;

/** Lower-cased address, or undefined when it cannot be an email address. */
export function normalizeEmail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(email)
    ? email
    : undefined;
}
