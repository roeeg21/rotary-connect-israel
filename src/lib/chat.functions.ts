import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ChatResponse, ConversationState } from "./conversation";
import { processChatTurn } from "./chat-turn.server";
import { conversationStateSchema, processMessageInputSchema } from "./conversation-validation";
import { saveConversationSession, getConversationSession } from "./chat.server";
import { generateId } from "./utils";
import { toRegistrationInput } from "./registration-interview";

/**
 * Server function to process a chat message
 */
export const processMessage = createServerFn({
  method: "POST",
})
  .validator(
    (data: {
      message: string;
      state: ConversationState;
      conversationHistory?: Array<{ id: string; role: string; content: string; timestamp: number }>;
    }) => processMessageInputSchema.parse(data),
  )
  .handler(async ({ data }): Promise<ChatResponse> => {
    const { message, state, conversationHistory } = data;

    try {
      return await processChatTurn(message, state as ConversationState, conversationHistory);
    } catch (error) {
      console.error("Error processing message:", error);

      // Return error response
      return {
        messages: [
          {
            id: generateId(),
            role: "assistant" as const,
            content:
              state.language === "he"
                ? "מצטער, אירעה שגיאה. נסה שוב בעוד רגע."
                : "Sorry, an error occurred. Please try again in a moment.",
            timestamp: Date.now(),
          },
        ],
        state: {},
      } satisfies ChatResponse;
    }
  });

const resumeSessionInputSchema = z.object({
  sessionId: z.string(),
});

/**
 * Server function to resume a saved session
 */
export const resumeSession = createServerFn({
  method: "POST",
})
  .validator((data: { sessionId: string }) => resumeSessionInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { sessionId } = data;

    try {
      const session = await getConversationSession(sessionId);

      if (!session) {
        return { found: false, session: null };
      }

      return { found: true, session };
    } catch (error) {
      console.error("Error resuming session:", error);
      return { found: false, session: null };
    }
  });

const completeRegistrationInputSchema = z.object({
  state: conversationStateSchema,
});

/**
 * Server function to complete registration
 */
export const completeRegistration = createServerFn({
  method: "POST",
})
  .validator((data: { state: ConversationState }) => completeRegistrationInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { state } = data;

    try {
      // Import the existing registration function
      const { upsertUserRegistration } = await import("./users.server");

      if (state.currentStage !== "completed")
        throw new Error("Please confirm the profile summary first");
      const registrationData = toRegistrationInput(state as ConversationState);

      // Save to database
      await upsertUserRegistration(registrationData);

      // Mark session as completed
      await saveConversationSession({
        ...(state as ConversationState),
        status: "completed",
        updatedAt: Date.now(),
      });

      return { success: true };
    } catch (error) {
      console.error("Error completing registration:", error);
      return { success: false, error: String(error) };
    }
  });
