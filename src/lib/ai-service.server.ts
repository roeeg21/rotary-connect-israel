import type { ChatMessage, ChatResponse, ConversationState } from "./conversation";
import { rememberUserMessage } from "./conversation-memory";
import { logError } from "./http.server";

/** "audited" keeps the earlier engine, which writes replies with AI and checks them with more AI. */
const isAudited = () => process.env["REGISTRATION_AI_MODE"]?.trim().toLowerCase() === "audited";

export async function processUserMessage(
  message: string,
  state: ConversationState,
  conversationHistory: ChatMessage[] = [],
): Promise<ChatResponse> {
  if (!isAudited()) {
    const { processRegistrationTurn } = await import("./registration-turn.server");
    return processRegistrationTurn(message, state);
  }
  const { createLocalFallbackResponse, processRegistrationMessage } =
    await import("./ai-registration-interviewer.server");
  try {
    return await processRegistrationMessage(message, conversationHistory, state);
  } catch (error) {
    logError("registration-interview", error);
    return createLocalFallbackResponse(
      message,
      rememberUserMessage(state, conversationHistory, message),
    );
  }
}
