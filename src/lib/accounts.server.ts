/** Accounts: creating them from a finished registration, reading, changing and deleting them. */
import { ObjectId, type ClientSession } from "mongodb";
import { normalizeEmail } from "./auth-shared";
import { getConversationSession } from "./chat.server";
import { logError, PublicError } from "./http.server";
import { getCollection, isDuplicateKeyError, withTransaction } from "./mongo.server";
import {
  checkAgainstDecoy,
  checkPassword,
  hashPassword,
  isTrustedHash,
  passwordProblem,
} from "./password.server";
import { attachOwnerPhoto, deleteUserPhotos } from "./photos.server";
import { getInterviewQuestions } from "./registration-interview";
import { validateRegistration, type PrivacyChoices } from "./registration-input";
import { chatToRegistrationData, dropEmpty } from "./registration-mapping";
import { registrationDataSchema, type RegistrationData } from "./registration-schema";
import { createDraft, getDraftDocument, type OwnedDraft } from "./registration-service.server";
import { enqueueSearchSync, runDueSearchJobs } from "./search-index.server";
import { endAllSessions, getSession, startSession, type Session } from "./session.server";

/** How long a repeated "create account" request still returns the created account. */
const COMPLETION_REPLAY_MS = 10 * 60 * 1000;
const VERIFIED_FOR_MS = 2 * 60 * 60 * 1000;

export type UserDocument = Partial<RegistrationData> & {
  _id: ObjectId;
  email: string;
  emailLower: string;
  passwordHash?: string;
  club?: string;
  onboarded?: boolean;
  emailVerified?: boolean;
  photoId?: string;
  createdAt: Date;
  updatedAt: Date;
};
type VerifiedEmailDocument = { _id: string; emailLower: string; expiresAt: Date };
type CompletionDocument = { _id: string; userId: ObjectId; expiresAt: Date };

export type AccountView = {
  firstName: string;
  lastName: string;
  email: string;
  club: string;
  photo?: string;
  onboarded: boolean;
  hasPassword: boolean;
  privacy: PrivacyChoices;
};

const users = () => getCollection<UserDocument>("users");

export function toAccountView(user: UserDocument): AccountView {
  return {
    firstName: user.firstName ?? "",
    lastName: user.lastName ?? "",
    email: user.email,
    club: user.clubId || user.customClub || user.club || "",
    ...(user.photoId && { photo: `/api/photos/${user.photoId}` }),
    onboarded: user.onboarded === true,
    hasPassword: isTrustedHash(user.passwordHash),
    privacy: {
      allowSearch: user.privacy?.allowSearch === true,
      showEmail: user.privacy?.showEmail === true,
      showPhone: user.privacy?.showPhone === true,
      showFamilyInfo: user.privacy?.showFamilyInfo === true,
    },
  };
}

// --- Proof of email ownership ------------------------------------------------------------------

/** Remembered on the server for this browser only. Nothing a page sends can claim this. */
export async function recordVerifiedEmail(ownerHash: string, email: string): Promise<void> {
  const verified = await getCollection<VerifiedEmailDocument>("verifiedEmails");
  await verified.updateOne(
    { _id: ownerHash },
    { $set: { emailLower: email, expiresAt: new Date(Date.now() + VERIFIED_FOR_MS) } },
    { upsert: true },
  );
}

export async function hasVerifiedEmail(ownerHash: string, email: string): Promise<boolean> {
  const verified = await getCollection<VerifiedEmailDocument>("verifiedEmails");
  const record = await verified.findOne({ _id: ownerHash, expiresAt: { $gt: new Date() } });
  return record?.emailLower === email;
}

// --- Finishing a registration ------------------------------------------------------------------

export type FinishRequest = {
  source: { type: "form"; draftId: string } | { type: "chat"; sessionId: string };
  password?: string | undefined;
  privacy: PrivacyChoices;
  consent: {
    dataAccuracy: boolean;
    privacyNotice: boolean;
    familyDataProcessing: boolean;
    marketingCommunications?: boolean | undefined;
  };
};

async function loadRegistration(ownerHash: string, source: FinishRequest["source"]) {
  if (source.type === "form") {
    const draft = await getDraftDocument(ownerHash, source.draftId);
    if (!draft) throw new PublicError("not_found", "Registration not found.", 404);
    return { input: dropEmpty(draft.data), accountId: draft.accountId };
  }
  const chat = await getConversationSession(source.sessionId);
  if (!chat) throw new PublicError("not_found", "Registration not found.", 404);
  if (getInterviewQuestions(chat.state, true).some((question) => question.required)) {
    throw new PublicError("incomplete", "Some required details are missing.");
  }
  return { input: chatToRegistrationData(chat.state) as unknown, accountId: undefined };
}

export async function finishRegistration(
  ownerHash: string,
  request: FinishRequest,
): Promise<AccountView> {
  const completions = await getCollection<CompletionDocument>("completions");
  const collection = await users();
  const completionId = `${ownerHash}:${request.source.type === "form" ? request.source.draftId : request.source.sessionId}`;

  // A repeated click or a retried request returns the account that was already created.
  const earlier = await completions.findOne({ _id: completionId, expiresAt: { $gt: new Date() } });
  if (earlier) {
    const user = await collection.findOne({ _id: earlier.userId });
    if (user) {
      await startSession(user._id, "registration");
      return toAccountView(user);
    }
  }

  const { input, accountId } = await loadRegistration(ownerHash, request.source);
  const { data, problems } = validateRegistration(input);
  if (!data) {
    const fields = problems.map((problem) => problem.field).join(", ");
    throw new PublicError("incomplete", `Please check these details: ${fields}`);
  }
  const { consent, privacy } = request;
  if (!consent.dataAccuracy || !consent.privacyNotice) {
    throw new PublicError("consent_required", "Please confirm the details and the privacy notice.");
  }
  const hasFamily = !!data.spouse || !!data.children?.length;
  if (hasFamily && !consent.familyDataProcessing) {
    throw new PublicError("family_consent_required", "Please confirm your family members agreed.");
  }

  const emailLower = normalizeEmail(data.email);
  if (!emailLower) throw new PublicError("invalid_email", "Please enter a valid email address.");
  const session = await getSession();
  const signedInUser = session && (await collection.findOne({ _id: session.userId }));
  const isOwnAccount = signedInUser?.emailLower === emailLower;
  if (accountId && !(isOwnAccount && accountId.equals(signedInUser._id))) {
    // Editing changes only the account it was started from, and never its email address.
    throw new PublicError("signed_out", "Please sign in again to save your changes.", 401);
  }
  if (!isOwnAccount && !(await hasVerifiedEmail(ownerHash, emailLower))) {
    throw new PublicError("email_unverified", "Please confirm your email address first.", 403);
  }

  const existing = await collection.findOne({ emailLower });
  // The email is proven, but replacing a finished profile needs a normal sign-in first.
  if (existing?.onboarded && !isOwnAccount) {
    throw new PublicError(
      "account_exists",
      "This email already has an account. Please sign in.",
      409,
    );
  }
  if (isOwnAccount && isTrustedHash(existing?.passwordHash) && request.password) {
    // Changing a password has its own path that asks for the current one.
    throw new PublicError("password_exists", "Change your password from your profile page.");
  }
  if (request.password) {
    const problem = passwordProblem(request.password);
    if (problem) throw new PublicError(`password_${problem}`, "Please choose a stronger password.");
  } else if (!isTrustedHash(existing?.passwordHash)) {
    throw new PublicError("password_required", "Please choose a password.");
  }
  const passwordHash = request.password ? await hashPassword(request.password) : undefined;

  const now = new Date();
  const userId = existing?._id ?? new ObjectId();
  const profile = {
    ...data,
    email: data.email.trim(),
    emailLower,
    club: data.clubId || data.customClub || "",
    onboarded: true,
    emailVerified: true,
    privacy: { ...privacy, profileVisibility: "rotary_members" as const },
    consent: { ...consent, timestamp: now.getTime() },
    ...(passwordHash && { passwordHash }),
    updatedAt: now,
  };

  const removed = Object.keys(registrationDataSchema.shape).filter((key) => !(key in profile));

  try {
    await withTransaction(async (transaction) => {
      const options = transaction ? { session: transaction } : {};
      // Filtering on the exact state read above makes a parallel registration for this email fail.
      await collection.updateOne(
        existing ? { _id: userId, updatedAt: existing.updatedAt } : { _id: userId },
        {
          $set: profile,
          $setOnInsert: { createdAt: now },
          // Details removed while editing must disappear from the account too.
          ...(removed.length && { $unset: Object.fromEntries(removed.map((key) => [key, true])) }),
        },
        { ...options, upsert: true },
      );
      const photoId = await attachOwnerPhoto(ownerHash, userId, transaction);
      if (photoId) await collection.updateOne({ _id: userId }, { $set: { photoId } }, options);
      await enqueueSearchSync(userId, transaction);
      await completions.updateOne(
        { _id: completionId },
        { $set: { userId, expiresAt: new Date(now.getTime() + COMPLETION_REPLAY_MS) } },
        { ...options, upsert: true },
      );
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new PublicError(
        "account_exists",
        "This email already has an account. Please sign in.",
        409,
      );
    }
    throw error;
  }
  await clearRegistration(ownerHash);
  if (!isOwnAccount) {
    if (passwordHash) await endAllSessions(userId);
    await startSession(userId, "registration");
  }
  await runDueSearchJobs(5);
  const user = await collection.findOne({ _id: userId });
  if (!user) throw new Error("Account missing after registration");
  return toAccountView(user);
}

/** What the last registration screen still has to ask for. */
export async function getFinishStatus(ownerHash: string, email: string) {
  const emailLower = normalizeEmail(email);
  if (!emailLower) throw new PublicError("invalid_email", "Please enter a valid email address.");
  const signedIn = await getSignedInUser();
  const own = signedIn?.emailLower === emailLower ? signedIn : null;
  if (own) {
    const { privacy, hasPassword } = toAccountView(own);
    return { emailVerified: true, needsPassword: !hasPassword, privacy };
  }
  return { emailVerified: await hasVerifiedEmail(ownerHash, emailLower), needsPassword: true };
}

/** Opens the signed-in person's saved profile in the form. */
export async function startProfileEdit(ownerHash: string, session: Session): Promise<OwnedDraft> {
  const user = await requireUser(session);
  return createDraft(ownerHash, "form", user, user._id);
}

/** Personal details must not linger in drafts once the account exists. */
async function clearRegistration(ownerHash: string): Promise<void> {
  try {
    await Promise.all([
      (await getCollection("drafts")).deleteMany({ ownerHash }),
      (await getCollection("chats")).deleteMany({ ownerHash }),
      (await getCollection<VerifiedEmailDocument>("verifiedEmails")).deleteOne({ _id: ownerHash }),
    ]);
  } catch (error) {
    // The account is saved; leftovers expire on their own.
    logError("clear-registration", error);
  }
}

// --- Signing in --------------------------------------------------------------------------------

export async function signInWithPassword(email: string, password: string): Promise<AccountView> {
  const collection = await users();
  const user = await collection.findOne({ emailLower: email });
  const wrong = () => new PublicError("wrong_credentials", "Incorrect email or password.", 401);
  if (!user || !isTrustedHash(user.passwordHash)) {
    await checkAgainstDecoy(password);
    throw wrong();
  }
  const { valid, needsUpgrade } = await checkPassword(password, user.passwordHash);
  if (!valid) throw wrong();
  if (needsUpgrade) {
    await collection.updateOne(
      { _id: user._id, passwordHash: user.passwordHash },
      { $set: { passwordHash: await hashPassword(password) } },
    );
  }
  await startSession(user._id, "password");
  return toAccountView(user);
}

/** For a proven email: signs in when there is a finished account, otherwise returns null. */
export async function signInWithVerifiedEmail(email: string): Promise<AccountView | null> {
  const user = await (await users()).findOne({ emailLower: email });
  if (!user?.onboarded) return null;
  await startSession(user._id, "code");
  return toAccountView(user);
}

export async function getSignedInUser(): Promise<UserDocument | null> {
  const session = await getSession();
  return session && (await users()).findOne({ _id: session.userId });
}

// --- Managing an account -----------------------------------------------------------------------

const RECENT_MS = 15 * 60 * 1000;
/** Sensitive changes need the password, or a sign-in by emailed code within the last 15 minutes. */
async function confirmIdentity(session: Session, user: UserDocument, password?: string) {
  if (password && user.passwordHash && (await checkPassword(password, user.passwordHash)).valid)
    return;
  if (session.method === "code" && Date.now() - session.createdAt.getTime() < RECENT_MS) return;
  throw new PublicError("wrong_password", "Please enter your current password.", 403);
}

/** The browser that registered must not get back in after a password change. */
async function forgetCompletions(userId: ObjectId): Promise<void> {
  await (await getCollection<CompletionDocument>("completions")).deleteMany({ userId });
}

async function requireUser(session: Session): Promise<UserDocument> {
  const user = await (await users()).findOne({ _id: session.userId });
  if (!user) throw new PublicError("signed_out", "Please sign in first.", 401);
  return user;
}

export async function changePassword(
  session: Session,
  newPassword: string,
  currentPassword?: string,
): Promise<void> {
  const user = await requireUser(session);
  await confirmIdentity(session, user, currentPassword);
  const problem = passwordProblem(newPassword);
  if (problem) throw new PublicError(`password_${problem}`, "Please choose a stronger password.");
  const passwordHash = await hashPassword(newPassword);
  await (
    await users()
  ).updateOne({ _id: user._id }, { $set: { passwordHash, updatedAt: new Date() } });
  await endAllSessions(user._id);
  await forgetCompletions(user._id);
  await startSession(user._id, "password");
}

export async function updatePrivacy(
  session: Session,
  privacy: PrivacyChoices,
): Promise<AccountView> {
  const user = await requireUser(session);
  const collection = await users();
  await withTransaction(async (transaction?: ClientSession) => {
    await collection.updateOne(
      { _id: user._id },
      {
        $set: {
          "privacy.allowSearch": privacy.allowSearch,
          "privacy.showEmail": privacy.showEmail,
          "privacy.showPhone": privacy.showPhone,
          "privacy.showFamilyInfo": privacy.showFamilyInfo,
          updatedAt: new Date(),
        },
      },
      transaction ? { session: transaction } : {},
    );
    await enqueueSearchSync(user._id, transaction);
  });
  await runDueSearchJobs(5);
  return toAccountView(await requireUser(session));
}

export async function deleteAccount(session: Session, currentPassword?: string): Promise<void> {
  const user = await requireUser(session);
  await confirmIdentity(session, user, currentPassword);
  const collection = await users();
  await withTransaction(async (transaction?: ClientSession) => {
    await collection.deleteOne({ _id: user._id }, transaction ? { session: transaction } : {});
    // An unfinished profile edit holds the same personal details as the account.
    await (
      await getCollection("drafts")
    ).deleteMany({ accountId: user._id }, transaction ? { session: transaction } : {});
    await deleteUserPhotos(user._id, transaction);
    await enqueueSearchSync(user._id, transaction);
  });
  await endAllSessions(user._id);
  await forgetCompletions(user._id);
  await runDueSearchJobs(5);
}
