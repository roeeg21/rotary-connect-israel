/** Server-side sign-in sessions. The browser holds a random token; the database holds its hash. */
import { ObjectId } from "mongodb";
import { envNumber } from "./app-env.server";
import {
  clearTokenCookie,
  hashToken,
  newToken,
  readTokenCookie,
  writeTokenCookie,
} from "./cookies.server";
import { PublicError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";

const COOKIE = "rc_session";
const DAY = 24 * 60 * 60;
const maxAgeSeconds = () => envNumber("SESSION_DAYS", 30, 1, 90) * DAY;
const RENEW_AFTER_MS = DAY * 1000;

export type SignInMethod = "code" | "password" | "registration";
type SessionDocument = {
  _id: string;
  userId: ObjectId;
  method: SignInMethod;
  createdAt: Date;
  renewedAt: Date;
  expiresAt: Date;
};
export type Session = { userId: ObjectId; method: SignInMethod; createdAt: Date };

/** Always issues a new token, so a token planted before sign-in is never promoted. */
export async function startSession(userId: ObjectId, method: SignInMethod): Promise<void> {
  const sessions = await getCollection<SessionDocument>("sessions");
  const previous = readTokenCookie(COOKIE);
  if (previous) await sessions.deleteOne({ _id: hashToken(previous) });
  const token = newToken();
  const now = new Date();
  await sessions.insertOne({
    _id: hashToken(token),
    userId,
    method,
    createdAt: now,
    renewedAt: now,
    expiresAt: new Date(now.getTime() + maxAgeSeconds() * 1000),
  });
  writeTokenCookie(COOKIE, token, maxAgeSeconds());
}

export async function getSession(): Promise<Session | null> {
  const token = readTokenCookie(COOKIE);
  if (!token || !isDatabaseConfigured()) return null;
  const sessions = await getCollection<SessionDocument>("sessions");
  const id = hashToken(token);
  const session = await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
  if (!session) return null;
  if (Date.now() - session.renewedAt.getTime() > RENEW_AFTER_MS) {
    const expiresAt = new Date(Date.now() + maxAgeSeconds() * 1000);
    await sessions.updateOne({ _id: id }, { $set: { renewedAt: new Date(), expiresAt } });
    writeTokenCookie(COOKIE, token, maxAgeSeconds());
  }
  return { userId: session.userId, method: session.method, createdAt: session.createdAt };
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) throw new PublicError("signed_out", "Please sign in first.", 401);
  return session;
}

export async function endSession(): Promise<void> {
  const token = readTokenCookie(COOKIE);
  if (!token) return;
  clearTokenCookie(COOKIE);
  if (isDatabaseConfigured()) {
    const sessions = await getCollection<SessionDocument>("sessions");
    await sessions.deleteOne({ _id: hashToken(token) });
  }
}

/** Used after a password change or account deletion. */
export async function endAllSessions(userId: ObjectId): Promise<void> {
  const sessions = await getCollection<SessionDocument>("sessions");
  await sessions.deleteMany({ userId });
}
