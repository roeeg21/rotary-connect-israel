import { createFileRoute } from "@tanstack/react-router";
import { processChatTurn } from "@/lib/chat-turn.server";
import { processMessageInputSchema } from "@/lib/conversation-validation";
import type { ConversationState, ChatMessage } from "@/lib/conversation";
import { generateId } from "@/lib/utils";

export const Route = createFileRoute("/api/chat/message")({
  server: { handlers: { POST: ({ request }) => handleChatMessage(request) } },
});

export async function handleChatMessage(request: Request) {
  try {
    const body = await request.json();
    const { message, state, history } = body as {
      message: string;
      state: ConversationState;
      history?: ChatMessage[];
    };

    if (!message || typeof message !== "string") {
      return Response.json({ error: "Message is required" }, { status: 400 });
    }

    if (!state || !state.sessionId) {
      return Response.json({ error: "State is required" }, { status: 400 });
    }

    const parsed = processMessageInputSchema.safeParse({
      message,
      state,
      conversationHistory: history,
    });
    if (!parsed.success)
      return Response.json({ error: "Invalid conversation data" }, { status: 400 });
    const response = await processChatTurn(
      parsed.data.message,
      parsed.data.state as ConversationState,
      parsed.data.conversationHistory,
    );

    return Response.json(response);
  } catch (error) {
    console.error("Chat message error:", error);

    // Return error message in the chat format
    return Response.json({
      messages: [
        {
          id: generateId(),
          role: "assistant" as const,
          content: "Sorry, an error occurred. Please try again.",
          timestamp: Date.now(),
        },
      ],
      state: {},
    });
  }
}
