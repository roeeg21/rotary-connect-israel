/**
 * Keeps the search index in step with accounts. Each change leaves one persistent job per account;
 * whichever server picks it up re-reads the account and rebuilds or removes its index document.
 */
import { randomUUID } from "node:crypto";
import type { ClientSession, ObjectId } from "mongodb";
import type { FamilyMember } from "@/data/family-members";
import type { UserDocument } from "./accounts.server";
import { keyedHash } from "./app-env.server";
import { logError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";
import { invalidateSearchCorpus } from "./search-corpus.server";
import { refreshEmbeddings } from "./search-embeddings.server";
import { projectUser } from "./search-projection.server";
import type { RegisteredMember } from "./smart-search";

export type SearchIndexDocument = {
  _id: ObjectId;
  profile: RegisteredMember;
  family: FamilyMember[];
  text: string;
  contentHash: string;
  visibility: "members";
  embedding?: number[];
  embeddingModel?: string;
  embeddingRetryAt?: Date;
  updatedAt: Date;
};
export type SearchJobDocument = {
  _id: ObjectId;
  status: "pending" | "running" | "failed";
  revision: number;
  attempts: number;
  runAt: Date;
  lockedUntil?: Date;
  /** Identifies the one worker that currently holds the job. */
  lockToken?: string;
  lastErrorCode?: string;
};

const LEASE_MS = 60_000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;
const jobs = () => getCollection<SearchJobDocument>("searchJobs");
const index = () => getCollection<SearchIndexDocument>("searchIndex");

/** A lock that is already held stays: the running worker sees the new revision and runs again. */
const requested = (now: Date) => ({
  $inc: { revision: 1 },
  $set: { status: "pending" as const, attempts: 0, runAt: now },
  $unset: { lastErrorCode: true as const },
});

/** Records that this account must be (re)indexed or removed. Safe to call repeatedly. */
export async function enqueueSearchSync(userId: ObjectId, session?: ClientSession): Promise<void> {
  await (
    await jobs()
  ).updateOne({ _id: userId }, requested(new Date()), {
    upsert: true,
    ...(session && { session }),
  });
}

async function claimJob(): Promise<SearchJobDocument | null> {
  const now = new Date();
  return (await jobs()).findOneAndUpdate(
    {
      status: { $in: ["pending", "failed", "running"] },
      runAt: { $lte: now },
      // A server that stopped halfway loses its lease, and the job becomes free again.
      $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lte: now } }],
    },
    {
      $set: {
        status: "running",
        lockedUntil: new Date(now.getTime() + LEASE_MS),
        lockToken: randomUUID(),
      },
      $inc: { attempts: 1 },
    },
    { sort: { runAt: 1 }, returnDocument: "after" },
  );
}

/** Rebuilds one person's index document from the account as it is now. */
async function syncUser(userId: ObjectId): Promise<void> {
  const collection = await index();
  const user = await (await getCollection<UserDocument>("users")).findOne({ _id: userId });
  const existing = await collection.findOne(
    { _id: userId },
    { projection: { "profile.id": 1, contentHash: 1 } },
  );
  // Keeping the first id means saved contacts survive a change of the server's secret.
  const publicId =
    existing?.profile.id ?? `u_${keyedHash("search-person", userId.toHexString()).slice(0, 24)}`;
  const projection = user && projectUser(user, publicId);
  if (!projection) {
    await collection.deleteOne({ _id: userId });
  } else {
    await collection.updateOne(
      { _id: userId },
      {
        $set: { ...projection, visibility: "members", updatedAt: new Date() },
        ...(existing?.contentHash !== projection.contentHash && {
          $unset: { embedding: true, embeddingModel: true, embeddingRetryAt: true },
        }),
      },
      { upsert: true },
    );
  }
  invalidateSearchCorpus();
}

async function runJob(job: SearchJobDocument): Promise<void> {
  const collection = await jobs();
  const mine = { _id: job._id, lockToken: job.lockToken ?? "" };
  try {
    await syncUser(job._id);
  } catch (error) {
    logError("search-index", error);
    const code = (error as { code?: unknown; name?: string }).code ?? (error as Error).name;
    const delay = Math.min(30_000 * 2 ** (job.attempts - 1), MAX_BACKOFF_MS);
    const failed = await collection.updateOne(
      { ...mine, revision: job.revision },
      {
        $set: {
          status: "failed",
          runAt: new Date(Date.now() + delay * (1 + Math.random() / 5)),
          lastErrorCode: String(code).slice(0, 60),
        },
        $unset: { lockedUntil: true, lockToken: true },
      },
    );
    if (!failed.matchedCount) await release(mine);
    return;
  }
  const { deletedCount } = await collection.deleteOne({ ...mine, revision: job.revision });
  if (deletedCount || (await release(mine))) return;
  // The lease ran out, so another worker may have written before us. Ours could be the older
  // state, so ask for one more pass.
  await enqueueSearchSync(job._id);
}

/** The account changed while the job ran: leave it for another run right away. */
async function release(mine: { _id: ObjectId; lockToken: string }): Promise<boolean> {
  const { matchedCount } = await (
    await jobs()
  ).updateOne(mine, {
    $set: { status: "pending" },
    $unset: { lockedUntil: true, lockToken: true },
  });
  return matchedCount > 0;
}

async function processJobs(limit: number): Promise<number> {
  for (let done = 0; done < limit; done++) {
    const job = await claimJob();
    if (!job) return done;
    await runJob(job);
  }
  return limit;
}

/** Processes jobs that are due. Never throws. */
export async function runDueSearchJobs(limit = 20): Promise<void> {
  if (!isDatabaseConfigured()) return;
  // Called right after an account changed, so what this server remembers may be out of date.
  invalidateSearchCorpus();
  await processSafely(limit);
}

async function processSafely(limit: number): Promise<void> {
  try {
    await processJobs(limit);
  } catch (error) {
    logError("search-jobs", error);
  }
}

let nextPoke = 0;
/** Called during searches: picks up leftover work now and then without making anyone wait. */
export function pokeSearchJobs(): void {
  if (!isDatabaseConfigured() || Date.now() < nextPoke) return;
  nextPoke = Date.now() + 15_000;
  void processSafely(10).then(() => refreshEmbeddings(5));
}

/**
 * Queues every account, plus index entries whose account is gone, and works until nothing is due.
 * Safe to repeat and to run next to a live server.
 */
export async function reindexAllUsers(): Promise<{
  queued: number;
  indexed: number;
  failed: number;
}> {
  const queue = await jobs();
  let queued = 0;
  for (const name of ["users", "searchIndex"] as const) {
    const cursor = (await getCollection<{ _id: ObjectId }>(name)).find(
      {},
      { projection: { _id: 1 }, batchSize: 500 },
    );
    let batch: ObjectId[] = [];
    const flush = async () => {
      if (!batch.length) return;
      const now = new Date();
      await queue.bulkWrite(
        batch.map((_id) => ({
          updateOne: { filter: { _id }, update: requested(now), upsert: true },
        })),
        { ordered: false },
      );
      if (name === "users") queued += batch.length;
      batch = [];
    };
    for await (const { _id } of cursor) {
      batch.push(_id);
      if (batch.length === 500) await flush();
    }
    await flush();
  }
  while ((await processJobs(200)) > 0);
  while ((await refreshEmbeddings(50)) > 0);
  return {
    queued,
    indexed: await (await index()).countDocuments({ visibility: "members" }),
    failed: await queue.countDocuments({ status: "failed" }),
  };
}
