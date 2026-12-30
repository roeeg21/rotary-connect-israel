/** Sends the site's emails through Brevo or, when it is not set up, through Resend. */
import { Resend } from "resend";

type Message = { subject: string; html: string; text: string };

const TIMEOUT_MS = 10_000;

function brevoAccount(): { key: string; sender: string } | undefined {
  const key = process.env["BREVO_API_KEY"]?.trim();
  const sender = process.env["BREVO_SENDER_EMAIL"]?.trim();
  return key && sender ? { key, sender } : undefined;
}

function resendKey(): string | undefined {
  const key = process.env["RESEND_API_KEY"];
  return key && key !== "re_your_api_key_here" ? key : undefined;
}

export function isEmailConfigured(): boolean {
  return !!brevoAccount() || !!resendKey();
}

/** Throws when the email was not accepted. */
export async function sendEmail(to: string, message: Message): Promise<void> {
  const brevo = brevoAccount();
  if (brevo) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": brevo.key,
        "content-type": "application/json",
      },
      // Brevo takes one kind of body per email, so the plain text version is left out.
      body: JSON.stringify({
        sender: { name: "Rotary Connect Israel", email: brevo.sender },
        to: [{ email: to }],
        subject: message.subject,
        htmlContent: message.html,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // The answer's text can repeat addresses, so only the status is kept for the log.
    if (!response.ok) {
      throw Object.assign(new Error("Brevo refused the email"), {
        name: `brevo_${response.status}`,
      });
    }
    return;
  }
  const { error } = await new Resend(resendKey()).emails.send({
    from: process.env["RESEND_FROM_EMAIL"] || "noreply@rotary-connect.co.il",
    to,
    ...message,
  });
  if (error) throw Object.assign(new Error("Resend refused the email"), { name: error.name });
}
