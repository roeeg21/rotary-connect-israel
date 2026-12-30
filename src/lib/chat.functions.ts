import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getLatestConversationSession, type ChatSessionDocument } from "./chat.server";
import { editRegistrationDetail, processChatTurn } from "./chat-turn.server";
import type { ConversationState } from "./conversation";
import { editDetailInputSchema, processMessageInputSchema } from "./conversation-validation";
import { getCollection, isDatabaseConfigured } from "./mongo.server";
import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";
import { findRegistrationOwner, requireRegistrationOwner } from "./registration-owner.server";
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
        data.conversationHistory as Parameters<typeof processChatTurn>[2],
      );
    }),
  );

/** Changes, or with an empty value removes, one detail. Costs no AI, so it has the wider draft limits. */
export const editDetail = createServerFn({ method: "POST" })
  .validator(editDetailInputSchema)
  .handler(({ data }) =>
    safely("edit-detail", async () => {
      await enforceIpLimit(LIMITS.draftPerIp);
      await enforceLimit(LIMITS.draftPerOwner, requireRegistrationOwner());
      return editRegistrationDetail(data.path, data.value, data.state as ConversationState);
    }),
  );

/** This browser's unfinished chat, if there is one. */
export const resumeSession = createServerFn({ method: "POST" }).handler(() =>
  safely("resume-chat", async () => {
    if (!isDatabaseConfigured() || !findRegistrationOwner()) return null;
    await enforceIpLimit(LIMITS.draftPerIp);
    const session = await getLatestConversationSession();
    return session && { state: session.state, messages: session.messages };
  }),
);

/** Starting over deletes the saved answers instead of leaving them until they expire. */
export const discardSession = createServerFn({ method: "POST" })
  .validator(z.object({ sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }))
  .handler(({ data }) =>
    safely("discard-chat", async () => {
      const ownerHash = findRegistrationOwner();
      if (!isDatabaseConfigured() || !ownerHash) return { deleted: false };
      await enforceIpLimit(LIMITS.draftPerIp);
      const chats = await getCollection<ChatSessionDocument>("chats");
      const { deletedCount } = await chats.deleteOne({ ownerHash, sessionId: data.sessionId });
      return { deleted: deletedCount > 0 };
    }),
  );
