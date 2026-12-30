/** Fixed-window limits shared by all servers through MongoDB, with an in-process fallback. */
import { keyedHash } from "./app-env.server";
import { clientAddress, logError, PublicError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";

type RateLimitDocument = { _id: string; count: number; expiresAt: Date };
export type Limit = { name: string; max: number; windowSeconds: number };

export const LIMITS = {
  // Per address and visitor together, so a stranger cannot lock somebody out. The higher ceiling
  // per address still stops attacks spread over many connections.
  codePerEmailAndIp: { name: "code-email-ip", max: 5, windowSeconds: 3600 },
  codePerEmail: { name: "code-email", max: 15, windowSeconds: 3600 },
  codePerEmailDaily: { name: "code-email-day", max: 40, windowSeconds: 86_400 },
  codePerIp: { name: "code-ip", max: 30, windowSeconds: 3600 },
  verifyPerIp: { name: "verify-ip", max: 60, windowSeconds: 3600 },
  passwordPerEmailAndIp: { name: "password-email-ip", max: 10, windowSeconds: 900 },
  passwordPerEmail: { name: "password-email", max: 100, windowSeconds: 900 },
  passwordPerIp: { name: "password-ip", max: 60, windowSeconds: 900 },
  chatPerOwner: { name: "chat-owner", max: 40, windowSeconds: 600 },
  chatPerIp: { name: "chat-ip", max: 200, windowSeconds: 3600 },
  newChatPerIp: { name: "chat-new-ip", max: 60, windowSeconds: 3600 },
  draftPerOwner: { name: "draft-owner", max: 120, windowSeconds: 600 },
  draftPerIp: { name: "draft-ip", max: 600, windowSeconds: 3600 },
  completePerIp: { name: "complete-ip", max: 20, windowSeconds: 3600 },
  voicePerOwner: { name: "voice-owner", max: 20, windowSeconds: 600 },
  voicePerIp: { name: "voice-ip", max: 100, windowSeconds: 3600 },
  photoPerOwner: { name: "photo-owner", max: 20, windowSeconds: 3600 },
  photoPerIp: { name: "photo-ip", max: 100, windowSeconds: 3600 },
  searchPerIp: { name: "search-ip", max: 300, windowSeconds: 600 },
  aiSearchPerIp: { name: "search-ai-ip", max: 30, windowSeconds: 600 },
  accountPerUser: { name: "account-user", max: 30, windowSeconds: 3600 },
} satisfies Record<string, Limit>;

const local = new Map<string, { count: number; expiresAt: number }>();

function countLocally(id: string, expiresAt: number): number {
  const now = Date.now();
  if (local.size > 10_000) {
    for (const [key, entry] of local) if (entry.expiresAt < now) local.delete(key);
    if (local.size > 10_000) local.clear();
  }
  const entry = local.get(id) ?? { count: 0, expiresAt };
  entry.count++;
  local.set(id, entry);
  return entry.count;
}

/** Counts one attempt and throws a 429 once the limit is passed. Subjects are stored only as hashes. */
export async function enforceLimit(limit: Limit, subject: string): Promise<void> {
  const windowMs = limit.windowSeconds * 1000;
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const expiresAt = windowStart + windowMs;
  let count: number;
  if (isDatabaseConfigured()) {
    const id = `${limit.name}:${keyedHash("rate-limit", subject)}:${windowStart}`;
    try {
      const collection = await getCollection<RateLimitDocument>("rateLimits");
      const document = await collection.findOneAndUpdate(
        { _id: id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(expiresAt) } },
        { upsert: true, returnDocument: "after" },
      );
      count = document?.count ?? 1;
    } catch (error) {
      logError("rate-limit", error);
      count = countLocally(id, expiresAt);
    }
  } else {
    count = countLocally(`${limit.name}:${subject}:${windowStart}`, expiresAt);
  }
  if (count > limit.max) {
    const seconds = Math.max(1, Math.ceil((expiresAt - now) / 1000));
    throw new PublicError(
      "rate_limited",
      "Too many attempts. Please wait and try again.",
      429,
      seconds,
    );
  }
}

/** Limits what one visitor can do to one subject without affecting the subject's owner. */
export function enforceSubjectAndIpLimit(limit: Limit, subject: string): Promise<void> {
  return enforceLimit(limit, `${subject}|${clientAddress()}`);
}

export function enforceIpLimit(limit: Limit): Promise<void> {
  return enforceLimit(limit, clientAddress());
}
