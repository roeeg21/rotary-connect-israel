import { logError, PublicError } from "./http.server";
import type { Result } from "./server-result";

export async function safely<T>(context: string, work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof PublicError) {
      const { code, message, retryAfterSeconds } = error;
      return { ok: false, code, message, ...(retryAfterSeconds && { retryAfterSeconds }) };
    }
    logError(context, error);
    return { ok: false, code: "server_error", message: "Something went wrong. Please try again." };
  }
}
