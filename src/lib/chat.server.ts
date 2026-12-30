/**
 * Stores registration chats. Each one is keyed by the browser's secret as well as its session id,
 * so knowing (or guessing) an id is never enough to read or change someone else's conversation.
 */
import type { ChatMessage, ConversationState } from "./conversation";
import { getCollection } from "./mongo.server";
import { requireRegistrationOwner } from "./registration-owner.server";

const EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export type ChatSessionDocument = {
  ownerHash: string;
  sessionId: string;
  state: ConversationState;
  messages: ChatMessage[];
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};

const chats = () => getCollection<ChatSessionDocument>("chats");

export async function saveConversationSession(
  state: ConversationState,
  messages?: ChatMessage[],
): Promise<void> {
  const ownerHash = requireRegistrationOwner();
  const { sessionId } = state;
  const now = new Date();
  await (
    await chats()
  ).updateOne(
    { ownerHash, sessionId },
    {
      $set: {
        state,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + EXPIRY_MS),
        ...(messages && { messages }),
      },
      $setOnInsert: { createdAt: now, ...(!messages && { messages: [] }) },
    },
    { upsert: true },
  );
}

export async function getConversationSession(
  sessionId: string,
): Promise<ChatSessionDocument | null> {
  const ownerHash = requireRegistrationOwner();
  return (await chats()).findOne({ ownerHash, sessionId }, { projection: { _id: 0 } });
}

/** The newest unfinished chat of this browser, for continuing after its local copy was lost. */
export async function getLatestConversationSession(): Promise<ChatSessionDocument | null> {
  const ownerHash = requireRegistrationOwner();
  return (await chats()).findOne(
    { ownerHash, "state.status": { $in: ["in_progress", "review"] } },
    { sort: { updatedAt: -1 }, projection: { _id: 0 } },
  );
}
