import { beforeEach, expect, it, vi } from "vitest";
import { applyChatResponse, createInitialState, createMessage } from "./conversation";
import { rememberFacts } from "./conversation-memory";
import { getConversationSession, saveConversationSession } from "./chat.server";
import { processUserMessage } from "./ai-service.server";
import { processChatTurn } from "./chat-turn.server";

vi.mock("./chat.server", () => ({
  getConversationSession: vi.fn(),
  saveConversationSession: vi.fn(),
}));
vi.mock("./ai-service.server", () => ({ processUserMessage: vi.fn() }));
beforeEach(() => vi.resetAllMocks());

it("restores persisted facts and full history when a reconnect sends an older snapshot", async () => {
  const stale = createInitialState("session", "en");
  const saved = rememberFacts({ ...stale, updatedAt: stale.updatedAt + 10 }, [
    { path: "preferences.contactTime", value: "evening" },
  ]);
  const previous = [
    createMessage("assistant", "Welcome"),
    createMessage("user", "Call in the evening"),
  ];
  vi.mocked(getConversationSession).mockResolvedValue({
    ownerHash: "owner",
    sessionId: "session",
    state: saved,
    messages: previous,
    createdAt: new Date(),
    updatedAt: new Date(),
    expiresAt: new Date(),
  });
  const reply = {
    state: saved,
    messages: [createMessage("assistant", "Evening contact is saved.")],
  };
  vi.mocked(processUserMessage).mockResolvedValue(reply);
  const response = await processChatTurn("Continue", stale);
  expect(processUserMessage).toHaveBeenCalledWith("Continue", saved, [
    ...previous,
    expect.objectContaining({ role: "user", content: "Continue" }),
  ]);
  expect(saveConversationSession).toHaveBeenCalledWith(
    expect.objectContaining({ memory: saved.memory }),
    [
      ...previous,
      expect.objectContaining({ role: "user", content: "Continue" }),
      ...reply.messages,
    ],
  );
  expect(response.messages).toEqual(reply.messages);
  expect(response.state.memory).toEqual(saved.memory);
});

it("waits for persistence before returning and stores the latest user message exactly once", async () => {
  vi.mocked(getConversationSession).mockResolvedValue(null);
  const state = createInitialState("session", "en");
  const userMessage = createMessage("user", "Name: Dana");
  const reply = {
    state: rememberFacts({ ...state, profile: { firstName: "Dana" } }),
    messages: [createMessage("assistant", "Saved.")],
  };
  vi.mocked(processUserMessage).mockResolvedValue(reply);
  let finishSave: () => void = () => {};
  vi.mocked(saveConversationSession).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
  );
  let returned = false;
  const pending = processChatTurn(userMessage.content, state, [userMessage]).then((value) => {
    returned = true;
    return value;
  });
  await vi.waitFor(() => expect(saveConversationSession).toHaveBeenCalledTimes(1));
  expect(returned).toBe(false);
  expect(saveConversationSession).toHaveBeenCalledWith(
    expect.objectContaining({
      profile: { firstName: "Dana" },
      memory: reply.state.memory,
    }),
    [userMessage, ...reply.messages],
  );
  finishSave();
  await pending;
  expect(returned).toBe(true);
});

it("keeps only the newest part of a very long history sent for an unknown chat", async () => {
  const state = createInitialState("session", "he");
  vi.mocked(getConversationSession).mockResolvedValue(null);
  vi.mocked(processUserMessage).mockResolvedValue({
    state,
    messages: [createMessage("assistant", "ok")],
  });
  const history = Array.from({ length: 1000 }, () => createMessage("user", "x".repeat(5000)));
  await processChatTurn("hello", state, history);
  const [, saved] = vi.mocked(saveConversationSession).mock.lastCall!;
  expect(JSON.stringify(saved).length).toBeLessThan(80_000);
});
