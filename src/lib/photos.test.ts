/**
 * Needs a throwaway database: TEST_MONGODB_URI=mongodb://127.0.0.1:27311 npx vitest run photos.test
 * Only addresses on this computer are accepted, so real data can never be touched.
 */
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const visitor = vi.hoisted(() => ({
  owner: undefined as string | undefined,
  userId: undefined as unknown,
}));
vi.mock("./registration-owner.server", () => ({
  findRegistrationOwner: () => visitor.owner,
  requireRegistrationOwner: () => (visitor.owner ??= "new-browser"),
}));
vi.mock("./session.server", () => ({
  getSession: async () =>
    visitor.userId ? { userId: visitor.userId, method: "code", createdAt: new Date() } : null,
}));
vi.mock("./rate-limit.server", async (original) => ({
  ...(await original<typeof import("./rate-limit.server")>()),
  enforceIpLimit: vi.fn(async () => {}),
  enforceLimit: vi.fn(async () => {}),
}));
vi.mock("./search-index.server", () => ({
  enqueueSearchSync: vi.fn(async () => {}),
  runDueSearchJobs: vi.fn(async () => {}),
}));

import { getCollection, getDb, getMongoClient, withTransaction } from "./mongo.server";
import {
  handleCurrentPhoto,
  handlePhotoRemoval,
  handlePhotoUpload,
  handlePhotoView,
} from "./photo-api.server";
import type { SavedPhoto } from "./photo-shared";
import { attachOwnerPhoto, deleteUserPhotos } from "./photos.server";
import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";
import { enqueueSearchSync } from "./search-index.server";

const uri = process.env["TEST_MONGODB_URI"];
/** Parsed by hand: a MongoDB address may list several hosts, and every one must be local. */
function assertLocal(address: string) {
  const hosts = /^mongodb:\/\/(?:[^@/]*@)?([^/?]+)/.exec(address)?.[1]?.split(",") ?? [];
  if (!hosts.length || !hosts.every((host) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))) {
    throw new Error("TEST_MONGODB_URI must point to this computer.");
  }
}
if (uri) assertLocal(uri);

const site = "http://localhost:5312";
const request = (path: string, init?: RequestInit) => new Request(`${site}${path}`, init);
const as = (owner?: string, userId?: ObjectId) => Object.assign(visitor, { owner, userId });

let picture: Buffer;
const send = (path = "/api/photos", headers: Record<string, string> = {}, body = picture) =>
  handlePhotoUpload(
    request(path, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg", ...headers },
      body: new Uint8Array(body),
    }),
  );
async function upload(path?: string): Promise<SavedPhoto> {
  const response = await send(path);
  expect(response.status).toBe(200);
  return (await response.json()) as SavedPhoto;
}
const view = (id: string, headers: Record<string, string> = {}) =>
  handlePhotoView(request(`/api/photos/${id}`, { headers }), id);

type Doc = Record<string, unknown> & { _id: string };
const photos = () => getCollection<Doc>("photos");
const users = () => getCollection<Record<string, unknown>>("users");
async function addUser(fields: Record<string, unknown> = {}): Promise<ObjectId> {
  const _id = new ObjectId();
  await (
    await users()
  ).insertOne({
    _id,
    emailLower: `${_id}@example.test`,
    onboarded: true,
    privacy: { allowSearch: true },
    ...fields,
  });
  return _id;
}

it("accepts only local test databases", () => {
  expect(() => assertLocal("mongodb://127.0.0.1:27311/?replicaSet=rs0")).not.toThrow();
  for (const address of [
    "mongodb+srv://cluster.example.net",
    "mongodb://localhost:1,db.example.net:2",
    "mongodb://localhost@db.example.net",
    "mongodb://localhost.example.net",
  ]) {
    expect(() => assertLocal(address)).toThrow();
  }
});

describe.skipIf(!uri)("photos in the database", () => {
  beforeAll(async () => {
    process.env["MONGODB_URI"] = uri;
    process.env["MONGODB_DB_NAME"] = `photo_test_${randomUUID().slice(0, 8)}`;
    delete process.env["MONGODB_USERS_COLLECTION"];
    picture = await sharp({
      create: { width: 500, height: 400, channels: 3, background: "#884422" },
    })
      .jpeg()
      .toBuffer();
  });
  afterAll(async () => {
    await (await getDb()).dropDatabase();
    await (await getMongoClient()).close();
  });
  beforeEach(async () => {
    as();
    await (await photos()).deleteMany({});
    await (await users()).deleteMany({});
    vi.clearAllMocks();
  });

  it("stores a pending photo as binary with an expiry, for this browser only", async () => {
    as("browser-a");
    const { id, url, savedTo } = await upload();
    expect([url, savedTo]).toEqual([`/api/photos/${id}`, "registration"]);
    expect(id).toMatch(/^[\w-]{32}$/);
    const document = await (await photos()).findOne({ _id: id }, { promoteBuffers: true });
    expect(document).toMatchObject({ ownerHash: "browser-a", contentType: "image/webp" });
    expect(document?.["bytes"]).toBeInstanceOf(Uint8Array);
    expect(document?.["size"]).toBe((document?.["bytes"] as Uint8Array).byteLength);
    expect((document?.["expiresAt"] as Date).getTime()).toBeGreaterThan(Date.now());
    expect(document).not.toHaveProperty("userId");
    expect(enforceIpLimit).toHaveBeenCalledWith(LIMITS.photoPerIp);
    expect(enforceLimit).toHaveBeenCalledWith(LIMITS.photoPerOwner, "browser-a");
  });

  it("replaces the previous pending photo, but not another browser's", async () => {
    as("browser-b");
    const other = await upload();
    as("browser-a");
    const first = await upload();
    const second = await upload();
    const left = await (await photos()).find().toArray();
    expect(left.map((photo) => photo._id).sort()).toEqual([other.id, second.id].sort());
    expect((await view(first.id)).status).toBe(404);
  });

  it("keeps exactly one photo after simultaneous uploads", async () => {
    as("browser-a");
    await Promise.all([upload(), upload(), upload()]);
    expect(await (await photos()).find().toArray()).toHaveLength(1);
  });

  it("attaches the newest photo once, and repeating it changes nothing", async () => {
    as("browser-a");
    const { id } = await upload();
    const userId = await addUser();
    await (
      await photos()
    ).insertMany([
      { _id: "old-attached", userId, createdAt: new Date(1) },
      { _id: "old-pending", ownerHash: "browser-a", createdAt: new Date(2) },
    ]);
    const attach = () => withTransaction((tx) => attachOwnerPhoto("browser-a", userId, tx));
    expect(await attach()).toBe(id);
    expect(await attach()).toBe(id);
    const left = await (await photos()).find().toArray();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ _id: id, userId });
    expect(left[0]).not.toHaveProperty("expiresAt");
    expect(left[0]).not.toHaveProperty("ownerHash");
  });

  it("attaches nothing when there is no photo or it expired", async () => {
    const userId = await addUser();
    expect(await attachOwnerPhoto("browser-a", userId)).toBeUndefined();
    await (
      await photos()
    ).insertOne({ _id: "expired", ownerHash: "browser-a", expiresAt: new Date(1) });
    expect(await attachOwnerPhoto("browser-a", userId)).toBeUndefined();
  });

  it("shows a pending photo only to its own browser", async () => {
    as("browser-a");
    const { id } = await upload();
    expect((await view(id)).status).toBe(200);
    as("browser-b");
    expect((await view(id)).status).toBe(404);
    as(undefined, await addUser());
    expect((await view(id)).status).toBe(404);
    as();
    expect((await view(id)).status).toBe(404);
  });

  it.each([
    { allowSearch: true, onboarded: true, others: 200 },
    { allowSearch: false, onboarded: true, others: 404 },
    { allowSearch: undefined, onboarded: true, others: 404 },
    { allowSearch: true, onboarded: false, others: 404 },
  ])(
    "attached photo, allowSearch $allowSearch, finished $onboarded: other members get $others",
    async ({ allowSearch, onboarded, others }) => {
      as("browser-a");
      const { id } = await upload();
      const holder = await addUser({ onboarded, privacy: { allowSearch } });
      await attachOwnerPhoto("browser-a", holder);

      as(undefined, holder);
      expect((await view(id)).status).toBe(200);
      as(undefined, await addUser());
      expect((await view(id)).status).toBe(others);
      // Neither guests nor the browser that once uploaded it may see it while signed out.
      as("browser-a");
      expect((await view(id)).status).toBe(404);
    },
  );

  it("answers identically for forbidden, missing and malformed ids", async () => {
    as("browser-a");
    const { id } = await upload();
    as("browser-b");
    const answers = await Promise.all(
      [id, "A".repeat(32), "../../etc", "$ne", ""].map(async (candidate) => {
        const response = await view(candidate);
        return [response.status, [...response.headers], await response.text()];
      }),
    );
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]?.[0]).toBe(404);
  });

  it("sends safe headers and answers 304 only to people who may see it", async () => {
    as("browser-a");
    const { id } = await upload();
    const response = await view(id);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/webp",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-disposition": "inline",
      "cache-control": "private, max-age=300",
      etag: `"${id}"`,
    });
    const shown = await sharp(await response.arrayBuffer()).metadata();
    expect([shown.format, shown.width, shown.height]).toEqual(["webp", 500, 400]);
    const etag = { "If-None-Match": `"${id}"` };
    expect((await view(id, etag)).status).toBe(304);
    as("browser-b");
    expect((await view(id, etag)).status).toBe(404);
  });

  it("changes the account photo right away and deletes the old one", async () => {
    const userId = await addUser();
    as("browser-a", userId);
    const first = await upload("/api/photos?target=account");
    const second = await upload("/api/photos?target=account");
    expect(second.savedTo).toBe("account");
    expect(await (await users()).findOne({ _id: userId })).toMatchObject({ photoId: second.id });
    expect((await (await photos()).find().toArray()).map((photo) => photo._id)).toEqual([
      second.id,
    ]);
    expect((await view(first.id)).status).toBe(404);
    expect(vi.mocked(enqueueSearchSync).mock.calls[0]?.[0]).toEqual(userId);

    const mine = await handleCurrentPhoto(request("/api/photos/mine?target=account"));
    expect(await mine.json()).toEqual({ url: second.url });
    await handlePhotoRemoval(request("/api/photos/mine?target=account", { method: "DELETE" }));
    expect(await (await photos()).find().toArray()).toEqual([]);
    expect(await (await users()).findOne({ _id: userId })).not.toHaveProperty("photoId");
  });

  it("does not touch the account unless asked, or while it is unfinished", async () => {
    const finished = await addUser();
    as("browser-a", finished);
    expect((await upload()).savedTo).toBe("registration");
    as("browser-a", await addUser({ onboarded: false }));
    expect((await upload("/api/photos?target=account")).savedTo).toBe("registration");
    as("browser-a");
    expect((await upload("/api/photos?target=account")).savedTo).toBe("registration");
    expect(await (await users()).find({ photoId: { $exists: true } }).toArray()).toEqual([]);
  });

  it("finds and removes this browser's pending photo", async () => {
    const mine = async () =>
      (await handleCurrentPhoto(request("/api/photos/mine"))).json() as Promise<unknown>;
    expect(await mine()).toEqual({ url: null });
    as("browser-a");
    const { url } = await upload();
    expect(await mine()).toEqual({ url });
    await handlePhotoRemoval(request("/api/photos/mine", { method: "DELETE" }));
    expect(await mine()).toEqual({ url: null });
  });

  it("deletes only that person's photos", async () => {
    const [one, two] = [new ObjectId(), new ObjectId()];
    await (
      await photos()
    ).insertMany([
      { _id: "one", userId: one },
      { _id: "two", userId: two },
    ]);
    await deleteUserPhotos(one);
    expect((await (await photos()).find().toArray()).map((photo) => photo._id)).toEqual(["two"]);
  });

  it("refuses other sites, oversized bodies and bad files without storing anything", async () => {
    as("browser-a");
    const evil = { Origin: "https://evil.example", Host: "localhost:5312" };
    expect((await send(undefined, evil)).status).toBe(403);
    const removal = request("/api/photos/mine", { method: "DELETE", headers: evil });
    expect((await handlePhotoRemoval(removal)).status).toBe(403);
    expect((await send(undefined, {}, Buffer.alloc(4_000_001))).status).toBe(413);
    expect((await send(undefined, { "Content-Type": "image/png" })).status).toBe(415);
    expect(await (await photos()).find().toArray()).toEqual([]);
  });
});
