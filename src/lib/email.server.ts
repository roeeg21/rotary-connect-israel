/** Sends the site's emails through a Gmail account or, when none is set, through Resend. */
import nodemailer from "nodemailer";
import { Resend } from "resend";

type Message = { subject: string; html: string; text: string };

const TIMEOUT_MS = 10_000;

/** Google shows app passwords in groups of four, so people paste them with spaces. */
function gmailAccount(): { user: string; pass: string } | undefined {
  const user = process.env["GMAIL_USER"]?.trim();
  const pass = process.env["GMAIL_APP_PASSWORD"]?.replace(/\s/g, "");
  return user && pass ? { user, pass } : undefined;
}

function resendKey(): string | undefined {
  const key = process.env["RESEND_API_KEY"];
  return key && key !== "re_your_api_key_here" ? key : undefined;
}

export function isEmailConfigured(): boolean {
  return !!gmailAccount() || !!resendKey();
}

/** Throws when the email was not accepted. */
export async function sendEmail(to: string, message: Message): Promise<void> {
  const gmail = gmailAccount();
  if (gmail) {
    const transport = nodemailer.createTransport({
      service: "gmail",
      auth: gmail,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
    await transport.sendMail({
      from: { name: "Rotary Connect Israel", address: gmail.user },
      // An object is used as it is; text would be parsed and could name several people.
      to: { name: "", address: to },
      ...message,
    });
    return;
  }
  const { error } = await new Resend(resendKey()).emails.send({
    from: process.env["RESEND_FROM_EMAIL"] || "noreply@rotary-connect.co.il",
    to,
    ...message,
  });
  if (error) throw Object.assign(new Error("Resend refused the email"), { name: error.name });
}
