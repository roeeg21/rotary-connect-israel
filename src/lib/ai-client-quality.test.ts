import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONVERSATION_QUALITY_RULES, withConversationQualityRules } from "./conversation-quality";

const mocks = vi.hoisted(() => ({
  complete: vi.fn(),
  model: vi.fn(),
  startChat: vi.fn(),
  sendMessage: vi.fn(),
}));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: mocks.complete } };
  },
}));
vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel = mocks.model;
  },
}));
const output = {
  response: "Which city do you live in?",
  updates: [{ path: "profile.email", value: "dana@example.com" }],
  facts: [{ path: "preferences.contactTime", value: "evening" }],
  skippedFields: ["profile.phone"],
  questionFields: ["profile.city"],
};
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "test-only-key");
  vi.stubEnv("GEMINI_API_KEY", "test-only-key");
});
afterEach(() => vi.unstubAllEnvs());

it("sends the verbatim policy, full history and object patch schemas to OpenAI", async () => {
  const { sendMessageWithSchema } = await import("./openai-client.server");
  const { interviewTurnSchema } = await import("./ai-registration-interviewer.server");
  mocks.complete.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(output) } }] });
  const history = [
    { role: "assistant" as const, content: "Welcome" },
    { role: "user" as const, content: "My email is dana@example.com" },
  ];
  const result = await sendMessageWithSchema(history, interviewTurnSchema, {
    systemPrompt: withConversationQualityRules("Interview respectfully."),
  });
  const request = mocks.complete.mock.calls[0]![0];
  expect(request.messages.slice(1)).toEqual(history);
  expect(request.messages[0].content.endsWith(CONVERSATION_QUALITY_RULES)).toBe(true);
  expect(request.messages[0].content).toMatch(
    /"updates":\s*\{[\s\S]*?"items":\s*\{\s*"type": "object"/,
  );
  expect(result).toEqual(output);
});

it("preserves the greeting, object schemas and question-path arrays through Gemini", async () => {
  const { sendMessageWithSchema } = await import("./gemini-client.server");
  const { interviewTurnSchema } = await import("./ai-registration-interviewer.server");
  mocks.model.mockReturnValue({ startChat: mocks.startChat });
  mocks.startChat.mockReturnValue({ sendMessage: mocks.sendMessage });
  mocks.sendMessage.mockResolvedValue({ response: { text: () => JSON.stringify(output) } });
  const result = await sendMessageWithSchema(
    [
      { role: "assistant", content: "Welcome" },
      { role: "user", content: "My email is dana@example.com" },
    ],
    interviewTurnSchema,
    { systemPrompt: withConversationQualityRules("Interview respectfully.") },
  );
  const request = mocks.model.mock.calls.at(-1)![0];
  expect(request.systemInstruction.endsWith(CONVERSATION_QUALITY_RULES)).toBe(true);
  expect(request.generationConfig.responseSchema.properties.updates.items.type).toBe("object");
  expect(mocks.startChat.mock.calls[0]![0].history).toEqual([
    { role: "user", parts: [{ text: "Begin the conversation." }] },
    { role: "model", parts: [{ text: "Welcome" }] },
  ]);
  expect(result.questionFields).toEqual(["profile.city"]);
  expect(result.skippedFields).toEqual(["profile.phone"]);
  expect(result.facts).toEqual(output.facts);
});
