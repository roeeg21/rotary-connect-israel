/** Profile photos: who may save, see and remove them. */
import type { ClientSession, ObjectId } from "mongodb";
import type { UserDocument } from "./accounts.server";
import { PublicError } from "./http.server";
import type { ProcessedImage } from "./image-processing.server";
import { getCollection, withTransaction } from "./mongo.server";
import { photoUrl, type PhotoTarget, type SavedPhoto } from "./photo-shared";
import { isPhotoId, newPhotoId, photoStore, type PhotoFile } from "./photo-store.server";
import { findRegistrationOwner, requireRegistrationOwner } from "./registration-owner.server";
import { enqueueSearchSync, runDueSearchJobs } from "./search-index.server";
import { getSession } from "./session.server";

/** Gives this browser's uploaded photo to the new account (inside the registration transaction). */
export function attachOwnerPhoto(
  ownerHash: string,
  userId: ObjectId,
  session?: ClientSession,
): Promise<string | undefined> {
  return photoStore.attach(ownerHash, userId, session);
}

export function deleteUserPhotos(userId: ObjectId, session?: ClientSession): Promise<void> {
  return photoStore.remove({ userId }, session);
}

const users = () => getCollection<UserDocument>("users");

/** The signed-in person with a finished account, when the page asked to change the account. */
async function accountFor(target: PhotoTarget) {
  const session = target === "account" ? await getSession() : null;
  if (!session) return null;
  return (await users()).findOne(
    { _id: session.userId, onboarded: true },
    { projection: { photoId: 1 } },
  );
}

/** Decides whose photo an upload will be. `subject` is for counting uploads. */
export async function photoOwner(target: PhotoTarget) {
  const account = await accountFor(target);
  if (account) return { userId: account._id, subject: `user:${account._id.toHexString()}` };
  const ownerHash = requireRegistrationOwner();
  return { ownerHash, subject: ownerHash };
}

async function changeAccountPhoto(userId: ObjectId, image?: ProcessedImage): Promise<string> {
  const id = newPhotoId();
  await withTransaction(async (transaction) => {
    // The account changes first: two changes at once then conflict here, and one waits its turn.
    const { matchedCount } = await (
      await users()
    ).updateOne(
      { _id: userId },
      image
        ? { $set: { photoId: id, updatedAt: new Date() } }
        : { $unset: { photoId: true }, $set: { updatedAt: new Date() } },
      transaction ? { session: transaction } : {},
    );
    if (!matchedCount) throw new PublicError("signed_out", "Please sign in first.", 401);
    if (image) await photoStore.replace({ userId }, id, image, transaction);
    else await photoStore.remove({ userId }, transaction);
    await enqueueSearchSync(userId, transaction);
  });
  await runDueSearchJobs(5);
  return id;
}

export async function savePhoto(
  owner: Awaited<ReturnType<typeof photoOwner>>,
  image: ProcessedImage,
): Promise<SavedPhoto> {
  if ("userId" in owner) {
    const id = await changeAccountPhoto(owner.userId, image);
    return { id, url: photoUrl(id), savedTo: "account" };
  }
  const id = newPhotoId();
  await photoStore.replace({ ownerHash: owner.ownerHash }, id, image);
  return { id, url: photoUrl(id), savedTo: "registration" };
}

export async function currentPhotoUrl(target: PhotoTarget): Promise<string | null> {
  const account = await accountFor(target);
  if (account) return account.photoId ? photoUrl(account.photoId) : null;
  const ownerHash = findRegistrationOwner();
  const id = ownerHash && (await photoStore.newest({ ownerHash }));
  return id ? photoUrl(id) : null;
}

export async function removeCurrentPhoto(target: PhotoTarget): Promise<void> {
  const account = await accountFor(target);
  if (account) {
    await changeAccountPhoto(account._id);
    return;
  }
  const ownerHash = findRegistrationOwner();
  if (ownerHash) await photoStore.remove({ ownerHash });
}

/** Everything a visitor may not see looks exactly like a photo that does not exist. */
export async function canSeePhoto(id: string): Promise<boolean> {
  if (!isPhotoId(id)) return false;
  const photo = await photoStore.find(id);
  if (!photo) return false;
  if (!photo.userId) return !!photo.ownerHash && photo.ownerHash === findRegistrationOwner();
  const session = await getSession();
  if (!session) return false;
  if (session.userId.equals(photo.userId)) return true;
  const shared = await (
    await users()
  ).findOne(
    { _id: photo.userId, onboarded: true, "privacy.allowSearch": true },
    { projection: { _id: 1 } },
  );
  return !!shared;
}

export const readPhoto = (id: string): Promise<PhotoFile | null> => photoStore.read(id);
