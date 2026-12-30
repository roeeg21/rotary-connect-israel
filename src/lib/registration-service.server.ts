/** Unfinished form registrations. Every query includes the owner, so an id alone gives no access. */
import { randomUUID } from "node:crypto";
import { PublicError } from "./http.server";
import { getCollection } from "./mongo.server";
import { sanitizeDraftData } from "./registration-input";
import type { RegistrationData, RegistrationDraft, RegistrationStep } from "./registration-schema";

const EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS_PER_OWNER = 5;

export type DraftDocument = {
  id: string;
  ownerHash: string;
  data: Partial<RegistrationData>;
  currentStep: RegistrationStep;
  completedSteps: RegistrationStep[];
  registrationMethod: "form" | "chat";
  version: number;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};
export type OwnedDraft = RegistrationDraft & { version: number };

const drafts = () => getCollection<DraftDocument>("drafts");

function toDraft(doc: DraftDocument): OwnedDraft {
  return {
    id: doc.id,
    data: doc.data as OwnedDraft["data"],
    currentStep: doc.currentStep,
    completedSteps: doc.completedSteps,
    registrationMethod: doc.registrationMethod,
    version: doc.version,
    createdAt: doc.createdAt.getTime(),
    updatedAt: doc.updatedAt.getTime(),
    expiresAt: doc.expiresAt.getTime(),
  };
}

export async function createDraft(
  ownerHash: string,
  method: "form" | "chat",
  initialData: unknown,
): Promise<OwnedDraft> {
  const collection = await drafts();
  const now = new Date();
  const draft: DraftDocument = {
    id: randomUUID(),
    ownerHash,
    data: sanitizeDraftData(initialData),
    currentStep: "personal",
    completedSteps: [],
    registrationMethod: method,
    version: 1,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + EXPIRY_MS),
  };
  await collection.insertOne(draft);
  const old = await collection
    .find({ ownerHash }, { projection: { id: 1 } })
    .sort({ updatedAt: -1 })
    .skip(MAX_DRAFTS_PER_OWNER)
    .toArray();
  if (old.length) await collection.deleteMany({ ownerHash, id: { $in: old.map((d) => d.id) } });
  return toDraft(draft);
}

export async function getDraft(ownerHash: string, id: string): Promise<OwnedDraft | null> {
  const doc = await (await drafts()).findOne({ ownerHash, id });
  return doc && toDraft(doc);
}

export async function getLatestDraft(ownerHash: string): Promise<OwnedDraft | null> {
  const doc = await (await drafts()).findOne({ ownerHash }, { sort: { updatedAt: -1 } });
  return doc && toDraft(doc);
}

/** Saves only when nobody saved in between (for example a second tab); otherwise reports a conflict. */
export async function updateDraft(
  ownerHash: string,
  id: string,
  version: number,
  updates: {
    data?: unknown;
    currentStep?: RegistrationStep | undefined;
    completedSteps?: RegistrationStep[] | undefined;
    registrationMethod?: "form" | "chat" | undefined;
  },
): Promise<OwnedDraft> {
  const collection = await drafts();
  const now = new Date();
  const set: Record<string, unknown> = {
    updatedAt: now,
    expiresAt: new Date(now.getTime() + EXPIRY_MS),
  };
  for (const [key, value] of Object.entries(sanitizeDraftData(updates.data))) {
    set[`data.${key}`] = value;
  }
  if (updates.currentStep) set["currentStep"] = updates.currentStep;
  if (updates.completedSteps) set["completedSteps"] = [...new Set(updates.completedSteps)];
  if (updates.registrationMethod) set["registrationMethod"] = updates.registrationMethod;
  const doc = await collection.findOneAndUpdate(
    { ownerHash, id, version },
    { $set: set, $inc: { version: 1 } },
    { returnDocument: "after" },
  );
  if (doc) return toDraft(doc);
  if (await collection.countDocuments({ ownerHash, id }, { limit: 1 })) {
    throw new PublicError("conflict", "This registration was changed in another tab.", 409);
  }
  throw new PublicError("not_found", "Registration not found.", 404);
}

export async function deleteDraft(ownerHash: string, id: string): Promise<boolean> {
  const { deletedCount } = await (await drafts()).deleteOne({ ownerHash, id });
  return deletedCount > 0;
}
