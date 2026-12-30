/** CONTRACT STUB: the photo work owns this file and replaces it. Signatures must stay. */
import type { ClientSession, ObjectId } from "mongodb";

/** Gives this browser's uploaded photo to the new account (inside the registration transaction). */
export async function attachOwnerPhoto(
  _ownerHash: string,
  _userId: ObjectId,
  _session?: ClientSession,
): Promise<string | undefined> {
  return undefined;
}

export async function deleteUserPhotos(_userId: ObjectId, _session?: ClientSession): Promise<void> {}
