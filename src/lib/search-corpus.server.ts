/** The registered people a signed-in viewer may see, kept in memory for a short time. */
import type { ObjectId } from "mongodb";
import type { UserDocument } from "./accounts.server";
import { logError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";
import { areEmbeddingsEnabled, embeddingModelId } from "./search-embeddings.server";
import type { SearchIndexDocument } from "./search-index.server";
import { getSession } from "./session.server";
import type { PeopleCorpus } from "./smart-search";

const FRESH_MS = 30_000;
const NEW_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export type RegisteredCorpus = PeopleCorpus & {
  /** Public id to embedding, for people who have one from the current model. */
  embeddings: Map<string, number[]>;
};

let cached: { loadedAt: number; corpus: Promise<RegisteredCorpus> } | undefined;

/** Called after every local index write, so a person's own change shows immediately. */
export function invalidateSearchCorpus(): void {
  cached = undefined;
}

async function load(): Promise<RegisteredCorpus> {
  const semantic = areEmbeddingsEnabled();
  const documents = await (
    await getCollection<SearchIndexDocument>("searchIndex")
  )
    .find(
      { visibility: "members" },
      {
        projection: { profile: 1, family: 1, ...(semantic && { embedding: 1, embeddingModel: 1 }) },
      },
    )
    .toArray();
  // Privacy choices are checked against the accounts too: turning something off takes effect even
  // while the matching index job is still waiting.
  const accounts = await (
    await getCollection<UserDocument>("users")
  )
    .find(
      { onboarded: true, "privacy.allowSearch": true },
      { projection: { privacy: 1, "consent.familyDataProcessing": 1, createdAt: 1 } },
    )
    .toArray();
  const byId = new Map(accounts.map((user) => [user._id.toHexString(), user]));

  const corpus: RegisteredCorpus = { members: [], family: [], embeddings: new Map() };
  const model = embeddingModelId();
  const createdAt = new Map<string, number>();
  for (const document of documents) {
    const user = byId.get((document._id as ObjectId).toHexString());
    if (!user) continue;
    const { contactInfo, ...profile } = document.profile;
    const { showEmail, showPhone, showFamilyInfo } = user.privacy ?? {};
    const contact = {
      ...(showEmail === true && contactInfo?.email && { email: contactInfo.email }),
      ...(showPhone === true && contactInfo?.phone && { phone: contactInfo.phone }),
    };
    const joined = user.createdAt?.getTime() ?? 0;
    createdAt.set(profile.id, joined);
    corpus.members.push({
      ...profile,
      ...(Date.now() - joined < NEW_FOR_MS && { isNew: true }),
      ...(Object.keys(contact).length && {
        contactInfo: {
          ...contact,
          ...(contactInfo?.preferredContact && { preferredContact: contactInfo.preferredContact }),
        },
      }),
    });
    if (showFamilyInfo === true && user.consent?.familyDataProcessing === true) {
      corpus.family.push(...document.family);
    }
    if (document.embedding && document.embeddingModel === model) {
      corpus.embeddings.set(profile.id, document.embedding);
    }
  }
  corpus.members.sort((a, b) => (createdAt.get(b.id) ?? 0) - (createdAt.get(a.id) ?? 0));
  return corpus;
}

/**
 * The registered people this request may see, or undefined for guests. This is the only way to
 * reach them, so every caller is covered by the same check.
 */
export async function visiblePeople(): Promise<RegisteredCorpus | undefined> {
  if (!isDatabaseConfigured() || !(await getSession())) return undefined;
  if (!cached || Date.now() - cached.loadedAt > FRESH_MS) {
    const entry = { loadedAt: Date.now(), corpus: load() };
    cached = entry;
    entry.corpus.catch(() => {
      if (cached === entry) cached = undefined;
    });
  }
  return cached.corpus;
}

/** For lists that are still useful without the registered people. */
export async function visiblePeopleOrNone(): Promise<RegisteredCorpus | undefined> {
  try {
    return await visiblePeople();
  } catch (error) {
    logError("search-corpus", error);
    return undefined;
  }
}
