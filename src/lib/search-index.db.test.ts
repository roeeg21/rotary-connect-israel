/** Needs a throwaway local database: TEST_MONGODB_URI=mongodb://127.0.0.1:27312/?replicaSet=rs0 */
import { Collection, ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserDocument } from "./accounts.server";
import type { SearchIndexDocument, SearchJobDocument } from "./search-index.server";
import { newUser, oldUser, SECRETS } from "./search-fixtures";

const uri = process.env["TEST_MONGODB_URI"];
if (uri && !/^mongodb:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/.test(uri)) {
  throw new Error("TEST_MONGODB_URI must point to this computer");
}
const mocks = vi.hoisted(() => ({ session: vi.fn(), embed: vi.fn(), project: vi.fn() }));
vi.mock("./session.server", () => ({ getSession: mocks.session }));
vi.mock("@tanstack/react-start/server", () => ({
  getRequestIP: () => "127.0.0.1",
  getRequestHeader: () => undefined,
}));
vi.mock("openai", () => ({
  default: class {
    embeddings = { create: mocks.embed };
  },
}));
vi.mock("./search-projection.server", async (original) => {
  const real = await original<typeof import("./search-projection.server")>();
  mocks.project.mockImplementation(real.projectUser);
  return { ...real, projectUser: mocks.project };
});

const { getCollection, getDb, getMongoClient, withTransaction } = await import("./mongo.server");
const { enqueueSearchSync, reindexAllUsers, runDueSearchJobs } =
  await import("./search-index.server");
const { invalidateSearchCorpus, visiblePeople } = await import("./search-corpus.server");
const { refreshEmbeddings } = await import("./search-embeddings.server");
const { findPerson, searchWithoutAi } = await import("./search-service.server");

const users = () => getCollection<UserDocument>("users");
const index = () => getCollection<SearchIndexDocument>("searchIndex");
const jobs = () => getCollection<SearchJobDocument>("searchJobs");
const add = async (user: UserDocument) => {
  await (await users()).insertOne(user);
  await enqueueSearchSync(user._id);
  await runDueSearchJobs();
  return user;
};
const change = async (user: UserDocument, fields: Record<string, unknown>) => {
  await (await users()).updateOne({ _id: user._id }, { $set: fields });
  await enqueueSearchSync(user._id);
};
const found = async (query: string) =>
  (await searchWithoutAi({ query, limit: 50 })).data.map((r) => r.id);

describe.skipIf(!uri)("search index in MongoDB", () => {
  beforeAll(async () => {
    vi.stubEnv("MONGODB_URI", uri);
    vi.stubEnv("MONGODB_DB_NAME", `search_test_${process.pid}`);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  beforeEach(async () => {
    vi.stubEnv("SEARCH_EMBEDDINGS", "off");
    mocks.session.mockResolvedValue({ userId: new ObjectId() });
    for (const collection of [await users(), await index(), await jobs()]) {
      await collection.deleteMany({});
    }
    invalidateSearchCorpus();
  });
  afterAll(async () => {
    await (await getDb()).dropDatabase();
    await (await getMongoClient()).close();
    vi.unstubAllEnvs();
  });

  it("makes a new account findable for signed-in people only", async () => {
    const user = await add(newUser());
    const document = (await (await index()).findOne({ _id: user._id }))!;
    const { _id, ...content } = document;
    for (const secret of [...SECRETS, user._id.toHexString()]) {
      expect(JSON.stringify(content)).not.toContain(secret);
    }
    expect(document).toMatchObject({ visibility: "members" });
    expect(document.embedding).toBeUndefined();
    expect(document.profile.id).toMatch(/^u_[0-9a-f]{24}$/);
    expect(await (await jobs()).countDocuments()).toBe(0);

    expect(await found("הידרולוגית")).toContain(document.profile.id);
    mocks.session.mockResolvedValue(null);
    expect(await found("הידרולוגית")).not.toContain(document.profile.id);
    expect((await findPerson(document.profile.id)).data).toBeUndefined();
    expect(await visiblePeople()).toBeUndefined();
  });

  it("follows privacy changes and deletion", async () => {
    const user = await add(newUser());
    const [id] = await found("הידרולוגית");
    await change(user, { "privacy.showFamilyInfo": false });
    await runDueSearchJobs();
    expect(await found("וטרינר")).not.toContain(`${id}-f1`);
    await change(user, { "privacy.allowSearch": false });
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(0);
    expect(await found("הידרולוגית")).toEqual([]);

    await change(user, { "privacy.allowSearch": true });
    await runDueSearchJobs();
    expect(await found("הידרולוגית")).toEqual([id]);
    await (await users()).deleteOne({ _id: user._id });
    await enqueueSearchSync(user._id);
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(0);
  });

  it("hides someone at once even while the job is still waiting", async () => {
    const user = await add(newUser());
    await (await users()).updateOne({ _id: user._id }, { $set: { "privacy.allowSearch": false } });
    invalidateSearchCorpus();
    expect(await (await index()).countDocuments()).toBe(1);
    expect(await found("הידרולוגית")).toEqual([]);
  });

  it("keeps one job per person and rolls back with the transaction", async () => {
    const id = new ObjectId();
    await enqueueSearchSync(id);
    await enqueueSearchSync(id);
    expect(await (await jobs()).find().toArray()).toMatchObject([{ revision: 2 }]);
    if (!uri?.includes("replicaSet")) return;
    await withTransaction(async (session) => {
      await enqueueSearchSync(new ObjectId(), session);
      throw new Error("stop");
    }).catch(() => {});
    expect(await (await jobs()).countDocuments()).toBe(1);
  });

  it("retries later with growing delays and stores no details of the failure", async () => {
    const user = newUser();
    await (await users()).insertOne(user);
    mocks.project.mockImplementationOnce(() => {
      throw new Error("secret detail");
    });
    await enqueueSearchSync(user._id);
    await runDueSearchJobs();
    const job = (await (await jobs()).findOne({ _id: user._id }))!;
    expect(job).toMatchObject({ status: "failed", attempts: 1, lastErrorCode: "Error" });
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(JSON.stringify(job)).not.toContain("secret detail");
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(0);
    await (await jobs()).updateOne({ _id: user._id }, { $set: { runAt: new Date(0) } });
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(1);
    expect(await (await jobs()).countDocuments()).toBe(0);
  });

  it("respects another server's lease and recovers it after a crash", async () => {
    const user = newUser();
    await (await users()).insertOne(user);
    await enqueueSearchSync(user._id);
    const lease = (ms: number) => ({
      $set: {
        status: "running" as const,
        lockToken: "other",
        lockedUntil: new Date(Date.now() + ms),
      },
    });
    await (await jobs()).updateOne({ _id: user._id }, lease(60_000));
    await enqueueSearchSync(user._id);
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(0);
    await (await jobs()).updateOne({ _id: user._id }, lease(-1));
    await runDueSearchJobs();
    expect(await (await index()).countDocuments()).toBe(1);
  });

  it("runs again when the account changed during the job", async () => {
    const user = newUser();
    await (await users()).insertOne(user);
    await enqueueSearchSync(user._id);
    mocks.project.mockClear();
    // The change lands after the index was written and just before the job is removed.
    const removal = vi.spyOn(Collection.prototype, "deleteOne").mockImplementation(async function (
      this: Collection,
      ...args
    ) {
      removal.mockRestore();
      await change(user, { firstName: "רונית" });
      return this.deleteOne(...args);
    });
    await runDueSearchJobs();
    expect(mocks.project).toHaveBeenCalledTimes(2);
    const document = await (await index()).findOne({ _id: user._id });
    expect(document?.profile.name.he).toBe("רונית זוהרי");
    expect(await (await jobs()).countDocuments()).toBe(0);
  });

  it("does each job once when servers work side by side", async () => {
    mocks.project.mockClear();
    const people = Array.from({ length: 12 }, (_, i) =>
      newUser({ emailLower: `p${i}@example.com` }),
    );
    await (await users()).insertMany(people);
    for (const { _id } of people) await enqueueSearchSync(_id);
    await Promise.all([runDueSearchJobs(20), runDueSearchJobs(20), runDueSearchJobs(20)]);
    expect(mocks.project).toHaveBeenCalledTimes(12);
    expect(await (await index()).countDocuments()).toBe(12);
  });

  it("indexes everyone who agreed, in both shapes, and clears leftovers", async () => {
    const privacy = { allowSearch: false, showEmail: true, showPhone: true, showFamilyInfo: true };
    await (
      await users()
    ).insertMany([newUser(), oldUser(), newUser({ emailLower: "no@example.com", privacy })]);
    const gone = newUser({ emailLower: "gone@example.com" });
    await add(gone);
    await (await users()).deleteOne({ _id: gone._id });
    expect(await reindexAllUsers()).toEqual({ queued: 3, indexed: 2, failed: 0 });
    expect(await reindexAllUsers()).toEqual({ queued: 3, indexed: 2, failed: 0 });
    expect((await found("Marine biologist"))[0]).toMatch(/^u_/);
    const family = await searchWithoutAi({
      query: "Glassblower",
      limit: 5,
      relationshipFilter: "spouse",
    });
    expect(family.data[0]).toMatchObject({ primaryMemberName: { en: "Gil Tavori" } });
  });

  it("embeds only when switched on, and again only when professional details change", async () => {
    vi.stubEnv("SEARCH_EMBEDDINGS", "on");
    vi.stubEnv("OPENAI_API_KEY", "test-only-key");
    mocks.embed.mockResolvedValue({ data: [{ embedding: [1, 0] }], usage: { prompt_tokens: 3 } });
    const user = await add(newUser());
    expect(mocks.embed).not.toHaveBeenCalled();
    expect(await refreshEmbeddings(5)).toBe(1);
    expect(mocks.embed.mock.calls[0]![0].input).not.toMatch(/דנה|זוהרי|@|050/);
    expect((await visiblePeople())?.embeddings.size).toBe(1);

    await change(user, { firstName: "רונית", "privacy.showEmail": true });
    await runDueSearchJobs();
    expect(await refreshEmbeddings(5)).toBe(0);
    await change(user, { "interests.expertise": ["הידראוליקה"] });
    await runDueSearchJobs();
    expect(await refreshEmbeddings(5)).toBe(1);
  });
});
