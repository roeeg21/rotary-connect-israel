import { processUserMessage } from "./ai-service.server";
import { getConversationSession, saveConversationSession } from "./chat.server";
import {
  applyChatResponse,
  createMessage,
  type ChatMessage,
  type ConversationState,
} from "./conversation";

/** Shared by the web server function and mobile endpoint. Never persist a partial transcript. */
export async function processChatTurn(
  message: string,
  state: ConversationState,
  history: ChatMessage[] = [],
) {
  let completeHistory = history;
  try {
    const saved = await getConversationSession(state.sessionId);
    if (saved) {
      const byId = new Map(saved.messages.map((item) => [item.id, item]));
      for (const item of history) byId.set(item.id, item);
      // Keep transcript order: client and server clocks can differ.
      completeHistory = [...byId.values()];
      // Database state is authoritative after a reconnect with an older client snapshot.
      if (saved.state.updatedAt >= state.updatedAt) state = saved.state;
    }
  } catch {
    console.warn("[ChatSession] Could not restore server snapshot", { sessionId: state.sessionId });
  }
  const latest = completeHistory.at(-1);
  if (latest?.role !== "user" || latest.content !== message) {
    completeHistory = [...completeHistory, createMessage("user", message)];
  }
  const response = await processUserMessage(message, state, completeHistory);
  const updated = applyChatResponse(state, response);
  // Await the write: serverless runtimes can stop after the HTTP response is returned.
  try {
    await saveConversationSession(updated, [...completeHistory, ...response.messages]);
  } catch {
    console.error("[ChatSession] Server persistence failed; client retains the session", {
      sessionId: state.sessionId,
    });
  }
  return { ...response, state: updated };
}
