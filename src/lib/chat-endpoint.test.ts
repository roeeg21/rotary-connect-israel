import { beforeEach, expect, it, vi } from "vitest";
import { createInitialState, createMessage } from "./conversation";
import { processChatTurn } from "./chat-turn.server";
import { handleChatMessage } from "../routes/api/chat/message";

vi.mock("./chat-turn.server", () => ({ processChatTurn: vi.fn() }));
beforeEach(() => vi.resetAllMocks());

it("accepts existing mobile sessions and passes all history to the shared service", async () => {
  const state = createInitialState("mobile-session", "en");
  const {
    pendingQuestions,
    contactInfo,
    networkingPreferences,
    consent,
    lastMessageAt,
    memory,
    ...legacy
  } = state;
  const history = [createMessage("assistant", "Welcome"), createMessage("user", "My name is Dana")];
  vi.mocked(processChatTurn).mockResolvedValue({
    state,
    messages: [createMessage("assistant", "Saved.")],
  });
  const response = await handleChatMessage(
    new Request("http://localhost/api/chat/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "My name is Dana", state: legacy, history }),
    }),
  );
  expect(response.status).toBe(200);
  expect(processChatTurn).toHaveBeenCalledWith(
    "My name is Dana",
    expect.objectContaining({
      sessionId: "mobile-session",
      pendingQuestions: [],
      contactInfo: {},
      consent: {},
    }),
    history,
  );
  expect((await response.json()).state.sessionId).toBe("mobile-session");
});

it("rejects malformed session memory before making a model request", async () => {
  const state = createInitialState("mobile-session", "en");
  const response = await handleChatMessage(
    new Request("http://localhost/api/chat/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "continue",
        state: { ...state, memory: { facts: ["bad shape"] } },
      }),
    }),
  );
  expect(response.status).toBe(400);
  expect(processChatTurn).not.toHaveBeenCalled();
});
