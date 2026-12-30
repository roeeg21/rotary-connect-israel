/** What server functions return, so pages never see internal error text. */
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; retryAfterSeconds?: number };
