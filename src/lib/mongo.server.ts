/**
 * The only place that connects to MongoDB. One pooled client per server process.
 * Callers get typed collections; indexes are created once per process.
 */
import {
  MongoClient,
  MongoServerError,
  ServerApiVersion,
  type ClientSession,
  type Collection,
  type Db,
  type Document,
} from "mongodb";
import { envNumber } from "./app-env.server";

export const COLLECTIONS = {
  users: () => process.env["MONGODB_USERS_COLLECTION"] || "users",
  sessions: () => "auth_sessions",
  codes: () => "auth_codes",
  verifiedEmails: () => "verified_emails",
  rateLimits: () => "rate_limits",
  drafts: () => "registration_drafts",
  chats: () => "registration_chats",
  completions: () => "registration_completions",
  photos: () => "profile_photos",
  searchIndex: () => "member_search_index",
  searchJobs: () => "search_index_jobs",
  aiUsage: () => "ai_usage",
} as const;
export type CollectionName = keyof typeof COLLECTIONS;

type MongoState = {
  uri?: string;
  client?: Promise<MongoClient>;
  indexes: Map<string, Promise<void>>;
};
const holder = globalThis as typeof globalThis & { __rotaryMongo?: MongoState };
const state = (): MongoState => (holder.__rotaryMongo ??= { indexes: new Map() });

export function isDatabaseConfigured(): boolean {
  return !!process.env["MONGODB_URI"];
}

export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env["MONGODB_URI"];
  if (!uri) throw new Error("Missing MONGODB_URI environment variable.");
  const current = state();
  if (!current.client || current.uri !== uri) {
    const client = new MongoClient(uri, {
      serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
      maxPoolSize: envNumber("MONGODB_MAX_POOL_SIZE", 10, 1, 200),
      maxIdleTimeMS: 60_000,
      serverSelectionTimeoutMS: 8_000,
      ignoreUndefined: true,
    });
    // Open database connections would otherwise keep a stopping container alive until it is killed.
    process.once("SIGTERM", () => void client.close());
    current.uri = uri;
    current.indexes = new Map();
    const connecting = client.connect();
    current.client = connecting;
    // A failed first connection must not poison every later request.
    connecting.catch(() => {
      if (current.client === connecting) current.client = undefined as never;
    });
  }
  return current.client!;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(process.env["MONGODB_DB_NAME"] || "rotary_connect_israel");
}

type IndexSpec = { key: Record<string, 1 | -1>; name: string; [option: string]: unknown };
const ttl = (name: string): IndexSpec => ({
  key: { expiresAt: 1 },
  name,
  expireAfterSeconds: 0,
});

/** Names match the indexes that already exist in production, so creating them again is a no-op. */
export const INDEXES: Partial<Record<CollectionName, IndexSpec[]>> = {
  users: [
    { key: { emailLower: 1 }, name: "users_email_unique", unique: true },
    { key: { createdAt: -1 }, name: "users_createdAt_desc" },
    { key: { updatedAt: -1 }, name: "users_updatedAt_desc" },
  ],
  sessions: [ttl("sessions_ttl"), { key: { userId: 1 }, name: "sessions_user" }],
  codes: [ttl("codes_ttl")],
  verifiedEmails: [ttl("verified_emails_ttl")],
  rateLimits: [ttl("rate_limits_ttl")],
  drafts: [
    { key: { ownerHash: 1, updatedAt: -1 }, name: "drafts_owner_updatedAt" },
    // Older databases already have this index under this name.
    ttl("expiresAt_1"),
  ],
  chats: [
    { key: { ownerHash: 1, sessionId: 1 }, name: "chats_owner_session_unique", unique: true },
    ttl("chats_ttl"),
  ],
  completions: [ttl("completions_ttl")],
  photos: [
    // Only photos that were never attached to an account carry expiresAt, so orphans clean themselves up.
    ttl("photos_orphan_ttl"),
    { key: { ownerHash: 1 }, name: "photos_owner" },
    { key: { userId: 1 }, name: "photos_user" },
  ],
  searchIndex: [{ key: { visibility: 1 }, name: "search_visibility" }],
  searchJobs: [{ key: { status: 1, runAt: 1 }, name: "search_jobs_due" }],
  aiUsage: [ttl("ai_usage_ttl")],
};

export async function getCollection<T extends Document>(
  name: CollectionName,
): Promise<Collection<T>> {
  const db = await getDb();
  const collection = db.collection<T>(COLLECTIONS[name]());
  const cacheKey = `${db.databaseName}:${collection.collectionName}`;
  const { indexes } = state();
  if (!indexes.has(cacheKey)) {
    const specs = INDEXES[name];
    const creating = specs
      ? collection.createIndexes(specs as never).then(() => {})
      : Promise.resolve();
    indexes.set(cacheKey, creating);
    creating.catch(() => indexes.delete(cacheKey));
  }
  await indexes.get(cacheKey);
  return collection;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

/** The driver can wrap the server's answer in its own "retryable writes" error. */
function isStandaloneServerError(error: unknown): boolean {
  const original = (error as { originalError?: unknown } | undefined)?.originalError;
  return [error, original].some(
    (item) =>
      item instanceof Error &&
      (item as MongoServerError).code === 20 &&
      /Transaction numbers are only allowed/i.test(item.message),
  );
}

/**
 * Runs all writes together or not at all. Standalone development servers cannot run transactions,
 * so there (and only there) the same steps run in order; every step must therefore be idempotent.
 */
export async function withTransaction<T>(
  work: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  const client = await getMongoClient();
  const session = client.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } catch (error) {
    if (!isStandaloneServerError(error)) throw error;
    return await work(undefined);
  } finally {
    await session.endSession();
  }
}
