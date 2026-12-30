import { createServerFn } from "@tanstack/react-start";
import type { ConversationState } from "./conversation";
import { getLatestConversationSession } from "./chat.server";
import { processChatTurn } from "./chat-turn.server";
import { processMessageInputSchema } from "./conversation-validation";
import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";
import { requireRegistrationOwner } from "./registration-owner.server";
import { safely } from "./safely.server";

export async function enforceChatLimits(): Promise<void> {
  await enforceIpLimit(LIMITS.chatPerIp);
  await enforceLimit(LIMITS.chatPerOwner, requireRegistrationOwner());
}

/** One chat message in, one reply and the updated state out. */
export const processMessage = createServerFn({ method: "POST" })
  .validator(processMessageInputSchema)
  .handler(({ data }) =>
    safely("chat-message", async () => {
      await enforceChatLimits();
      return processChatTurn(
        data.message,
        data.state as ConversationState,
        data.conversationHistory,
      );
    }),
  );

/** This browser's unfinished chat, if there is one. */
export const resumeSession = createServerFn({ method: "POST" }).handler(() =>
  safely("resume-chat", async () => {
    await enforceChatLimits();
    const session = await getLatestConversationSession();
    return session && { state: session.state, messages: session.messages };
  }),
);
