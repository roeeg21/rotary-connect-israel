/** Shared by every AI provider client: limits, usage numbers and the compact JSON request. */
import { envNumber } from "./app-env.server";

export type AiTokenUsage = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
};

/** One small request for a JSON object. `system` never changes, so providers can cache it. */
export type JsonRequest = { system: string; input: string; maxTokens: number; model: string };
export type JsonCompletion = { text: string; usage: AiTokenUsage };

export const requestTimeoutMs = () => envNumber("AI_REQUEST_TIMEOUT_MS", 20_000, 1_000, 120_000);
export const maxRetries = () => envNumber("AI_MAX_RETRIES", 1, 0, 3);

/** The reply was unusable. The message never quotes it, because it can hold personal details. */
export class InvalidAiReplyError extends Error {
  override name = "InvalidAiReplyError";
}
