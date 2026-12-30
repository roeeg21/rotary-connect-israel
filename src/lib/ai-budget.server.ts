/** Daily AI spending limits and usage counters. Counts only: no prompts, replies or identities. */
import { envNumber } from "./app-env.server";
import { logError, PublicError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";

export type AiScope = "chat" | "voice" | "search" | "embedding";
type AiUsageDocument = {
  _id: string;
  day: string;
  scope: AiScope;
  provider: string;
  model: string;
  calls: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  totalMs: number;
  expiresAt: Date;
};
export type AiUsage = {
  scope: AiScope;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
  ok: boolean;
};

const today = () => new Date().toISOString().slice(0, 10);
let spent: { day: string; tokens: number; readAt: number } | undefined;

/** Throws once the whole app has used its tokens for the day. Callers fall back to ordinary code. */
export async function assertAiBudget(): Promise<void> {
  const limit = envNumber("AI_DAILY_TOKEN_LIMIT", 2_000_000);
  const day = today();
  if (isDatabaseConfigured() && (spent?.day !== day || Date.now() - spent.readAt > 30_000)) {
    try {
      const usage = await getCollection<AiUsageDocument>("aiUsage");
      const documents = await usage.find({ day }).toArray();
      const tokens = documents.reduce((sum, item) => sum + item.inputTokens + item.outputTokens, 0);
      spent = { day, tokens, readAt: Date.now() };
    } catch (error) {
      logError("ai-budget", error);
    }
  }
  if (spent?.day === day && spent.tokens >= limit) {
    throw new PublicError("ai_budget", "The assistant is unavailable right now.", 503);
  }
}

export async function recordAiUsage(usage: AiUsage): Promise<void> {
  const day = today();
  const tokens = usage.inputTokens + usage.outputTokens;
  spent =
    spent?.day === day ? { ...spent, tokens: spent.tokens + tokens } : { day, tokens, readAt: 0 };
  if (!isDatabaseConfigured()) return;
  try {
    const collection = await getCollection<AiUsageDocument>("aiUsage");
    const { scope, provider, model } = usage;
    await collection.updateOne(
      { _id: `${day}:${scope}:${provider}:${model}` },
      {
        $inc: {
          calls: 1,
          failures: usage.ok ? 0 : 1,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalMs: Math.round(usage.ms),
        },
        $setOnInsert: {
          day,
          scope,
          provider,
          model,
          expiresAt: new Date(Date.now() + 400 * 24 * 60 * 60 * 1000),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    logError("ai-usage", error);
  }
}
