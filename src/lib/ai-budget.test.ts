import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("MONGODB_URI", "");
  vi.stubEnv("AI_DAILY_TOKEN_LIMIT", "100000");
});
afterEach(() => vi.unstubAllEnvs());

it("one feature using up its share does not switch off the others", async () => {
  const { assertAiBudget, recordAiUsage } = await import("./ai-budget.server");
  const call = { provider: "p", model: "m", outputTokens: 0, ms: 1, ok: true };
  await recordAiUsage({ ...call, scope: "search", inputTokens: 90_000 });
  await expect(assertAiBudget("search")).rejects.toMatchObject({ code: "ai_budget" });
  await expect(assertAiBudget("chat")).resolves.toBeUndefined();
  await expect(assertAiBudget("voice")).resolves.toBeUndefined();
});
