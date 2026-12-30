import { createFileRoute } from "@tanstack/react-router";
import { enforceChatLimits } from "@/lib/chat-limits.server";
import { processChatTurn } from "@/lib/chat-turn.server";
import type { ChatMessage, ConversationState } from "@/lib/conversation";
import { processMessageInputSchema } from "@/lib/conversation-validation";
import { assertSameOrigin, errorResponse, PublicError, readJson } from "@/lib/http.server";

const MAX_BYTES = 200_000;

/** The mobile app's chat endpoint. */
export const Route = createFileRoute("/api/chat/message")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          await enforceChatLimits();
        } catch (error) {
          return errorResponse(error, "mobile-chat");
        }
        return handleChatMessage(request);
      },
    },
  },
});

export async function handleChatMessage(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body = (await readJson(request, MAX_BYTES)) as Record<string, unknown> | null;
    const parsed = processMessageInputSchema.safeParse({
      message: body?.["message"],
      state: body?.["state"],
      conversationHistory: body?.["history"],
    });
    if (!parsed.success) {
      throw new PublicError("invalid_input", "The conversation data is not valid.");
    }
    const { messages, state, nextStage, shouldAdvanceStage } = await processChatTurn(
      parsed.data.message,
      parsed.data.state as ConversationState,
      parsed.data.conversationHistory as ChatMessage[] | undefined,
    );
    return Response.json(
      { messages, state, nextStage, shouldAdvanceStage },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error, "mobile-chat");
  }
}
