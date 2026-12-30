/**
 * Where photos live. Everything else goes through PhotoStore, so the bytes can move to file storage
 * (S3 and similar) by writing another PhotoStore, without touching the rules about who sees what.
 */
import { randomBytes } from "node:crypto";
import { Binary, type ClientSession, type ObjectId } from "mongodb";
import { envNumber } from "./app-env.server";
import type { ProcessedImage } from "./image-processing.server";
import { getCollection } from "./mongo.server";

/** Pending photos belong to a browser (ownerHash) and expire; attached ones belong to an account. */
export type PhotoOwner = { ownerHash: string } | { userId: ObjectId };
export type PhotoInfo = { id: string; ownerHash?: string; userId?: ObjectId };
export type PhotoFile = { bytes: Uint8Array<ArrayBuffer>; contentType: string };

export interface PhotoStore {
  /** Saves the photo and removes the owner's earlier ones. */
  replace(owner: PhotoOwner, id: string, image: ProcessedImage, tx?: ClientSession): Promise<void>;
  /** Who a photo belongs to. Expired photos do not exist. */
  find(id: string): Promise<PhotoInfo | null>;
  read(id: string): Promise<PhotoFile | null>;
  newest(owner: PhotoOwner, tx?: ClientSession): Promise<string | undefined>;
  /** Moves the browser's newest pending photo to the account and removes all others of both. */
  attach(ownerHash: string, userId: ObjectId, tx?: ClientSession): Promise<string | undefined>;
  remove(owner: PhotoOwner, tx?: ClientSession): Promise<void>;
}

type PhotoDocument = {
  _id: string;
  ownerHash?: string;
  userId?: ObjectId;
  contentType: string;
  bytes: Binary;
  width: number;
  height: number;
  size: number;
  createdAt: Date;
  expiresAt?: Date;
};

const PHOTO_ID = /^[A-Za-z0-9_-]{32}$/;
export const newPhotoId = () => randomBytes(24).toString("base64url");
export const isPhotoId = (id: string) => PHOTO_ID.test(id);

const photos = () => getCollection<PhotoDocument>("photos");
const DAY_MS = 24 * 60 * 60 * 1000;
/** As long as the registration itself is kept. */
const pendingMs = () => envNumber("PHOTO_PENDING_DAYS", 30, 1, 90) * DAY_MS;
const inside = (tx?: ClientSession) => (tx ? { session: tx } : {});
/** MongoDB removes expired documents about once a minute, so reads must check as well. */
const unexpired = () => ({
  $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
});
const newestFirst = { createdAt: -1, _id: -1 } as const;

export const photoStore: PhotoStore = {
  async replace(owner, id, image, tx) {
    const collection = await photos();
    const createdAt = new Date();
    await collection.insertOne(
      {
        _id: id,
        ...owner,
        contentType: image.contentType,
        bytes: new Binary(image.bytes),
        width: image.width,
        height: image.height,
        size: image.bytes.byteLength,
        createdAt,
        ...("ownerHash" in owner && { expiresAt: new Date(createdAt.getTime() + pendingMs()) }),
      },
      inside(tx),
    );
    // Only older ones, so two uploads at the same moment cannot remove each other.
    await collection.deleteMany(
      { ...owner, $or: [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: id } }] },
      inside(tx),
    );
  },

  async find(id) {
    const document = await (
      await photos()
    ).findOne({ _id: id, ...unexpired() }, { projection: { ownerHash: 1, userId: 1 } });
    if (!document) return null;
    const { ownerHash, userId } = document;
    return { id, ...(ownerHash && { ownerHash }), ...(userId && { userId }) };
  },

  async read(id) {
    const document = await (
      await photos()
    ).findOne({ _id: id }, { projection: { bytes: 1, contentType: 1 } });
    return (
      document && {
        bytes: new Uint8Array(document.bytes.value()),
        contentType: document.contentType,
      }
    );
  },

  async newest(owner, tx) {
    const document = await (
      await photos()
    ).findOne(
      { ...owner, ...unexpired() },
      { ...inside(tx), sort: newestFirst, projection: { _id: 1 } },
    );
    return document?._id;
  },

  async attach(ownerHash, userId, tx) {
    const collection = await photos();
    const attached = await collection.findOneAndUpdate(
      { ownerHash, ...unexpired() },
      { $set: { userId }, $unset: { ownerHash: true, expiresAt: true } },
      { ...inside(tx), sort: newestFirst, projection: { _id: 1 } },
    );
    // Repeating this after it already worked finds nothing pending and keeps the account's photo.
    if (!attached) return this.newest({ userId }, tx);
    await collection.deleteMany(
      { _id: { $ne: attached._id }, $or: [{ userId }, { ownerHash }] },
      inside(tx),
    );
    return attached._id;
  },

  async remove(owner, tx) {
    await (await photos()).deleteMany(owner, inside(tx));
  },
};
