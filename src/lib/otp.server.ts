/**
 * One-time codes sent by email. Codes live in MongoDB (serverless instances do not share memory),
 * are stored only as keyed hashes, expire after ten minutes and allow five attempts.
 */
import { randomInt } from "node:crypto";
import { Resend } from "resend";
import { isLocalEnvironment, keyedHash } from "./app-env.server";
import { hashToken, newToken } from "./cookies.server";
import { logError, PublicError } from "./http.server";
import { getCollection } from "./mongo.server";
import {
  enforceIpLimit,
  enforceLimit,
  enforceSubjectAndIpLimit,
  LIMITS,
} from "./rate-limit.server";
import { CODE_LENGTH, normalizeEmail } from "./auth-shared";

const EXPIRY_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
export type CodePurpose = "sign-in" | "registration";

type CodeDocument = {
  _id: string;
  purpose: CodePurpose;
  emailLower: string;
  codeHash: string;
  /** Set for registrations, so a code only works in the browser that asked for it. */
  ownerHash?: string;
  attempts: number;
  expiresAt: Date;
};

export function isEmailConfigured(): boolean {
  const key = process.env["RESEND_API_KEY"];
  return !!key && key !== "re_your_api_key_here";
}

const hashCode = (id: string, code: string) => keyedHash("one-time-code", `${id}:${code}`);

export async function sendCode(
  rawEmail: string,
  purpose: CodePurpose,
  ownerHash?: string,
): Promise<{ sessionKey: string; email: string }> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new PublicError("invalid_email", "Please enter a valid email address.");
  await enforceIpLimit(LIMITS.codePerIp);
  await enforceSubjectAndIpLimit(LIMITS.codePerEmailAndIp, email);
  await enforceLimit(LIMITS.codePerEmail, email);
  await enforceLimit(LIMITS.codePerEmailDaily, email);

  const sessionKey = newToken();
  const _id = hashToken(sessionKey);
  const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
  const codes = await getCollection<CodeDocument>("codes");
  await codes.insertOne({
    _id,
    purpose,
    emailLower: email,
    codeHash: hashCode(_id, code),
    ...(ownerHash && { ownerHash }),
    attempts: 0,
    expiresAt: new Date(Date.now() + EXPIRY_MS),
  });

  if (isEmailConfigured()) {
    const { error } = await new Resend(process.env["RESEND_API_KEY"]).emails.send({
      from: process.env["RESEND_FROM_EMAIL"] || "noreply@rotary-connect.co.il",
      to: email,
      ...codeEmail(code),
    });
    if (error) {
      await codes.deleteOne({ _id });
      logError("send-code", { name: error.name });
      throw new PublicError("email_failed", "We couldn't send the email. Please try again.", 502);
    }
  } else if (isLocalEnvironment()) {
    console.info(`[local only] One-time code: ${code}`);
  } else {
    await codes.deleteOne({ _id });
    throw new PublicError("email_unavailable", "Email is not available right now.", 503);
  }
  return { sessionKey, email };
}

/** Returns the proven email address. Each code works once. */
export async function verifyCode(
  sessionKey: string,
  code: string,
  purpose: CodePurpose,
  ownerHash?: string,
): Promise<string> {
  await enforceIpLimit(LIMITS.verifyPerIp);
  const codes = await getCollection<CodeDocument>("codes");
  const _id = hashToken(sessionKey);
  // Counting the attempt and reading the code is one step, so parallel guesses cannot exceed the limit.
  const record = await codes.findOneAndUpdate(
    { _id, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (!record || record.ownerHash !== ownerHash) {
    throw new PublicError("code_expired", "This code has expired. Please request a new one.");
  }
  if (record.codeHash !== hashCode(_id, code)) {
    if (record.attempts >= MAX_ATTEMPTS) await codes.deleteOne({ _id });
    throw new PublicError("code_wrong", "Incorrect code. Please check it and try again.");
  }
  const { deletedCount } = await codes.deleteOne({ _id });
  if (!deletedCount) throw new PublicError("code_expired", "This code was already used.");
  return record.emailLower;
}

function codeEmail(code: string) {
  return {
    subject: "Rotary Connect Israel - קוד כניסה",
    html: `<!DOCTYPE html>
<html dir="rtl" lang="he">
<body style="font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;margin:0;padding:24px;background:#f5f5f5">
<div style="max-width:480px;margin:auto;background:#fff;border-radius:8px;overflow:hidden">
<div style="background:#17458f;padding:24px;text-align:center"><h1 style="color:#fff;margin:0;font-size:22px">Rotary Connect Israel</h1></div>
<div style="padding:32px;text-align:center">
<p style="color:#333;font-size:16px;margin:0 0 24px">הקוד שלך הוא / Your code is</p>
<p dir="ltr" style="font-size:34px;font-weight:700;letter-spacing:8px;color:#17458f;margin:0">${code}</p>
<p style="color:#555;font-size:14px;margin:24px 0 0">הקוד תקף ל-10 דקות. אין למסור אותו לאף אחד.<br>Valid for 10 minutes. Never share it.</p>
<p style="color:#666;font-size:12px;margin:16px 0 0">אם לא ביקשת קוד זה, אפשר להתעלם מההודעה.</p>
</div></div></body></html>`,
    text: `הקוד שלך ל-Rotary Connect Israel: ${code}\nהקוד תקף ל-10 דקות. אין למסור אותו לאף אחד.\n\nYour code: ${code} (valid for 10 minutes)`,
  };
}
