import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isEmailConfigured, sendEmail } from "./email.server";

const mocks = vi.hoisted(() => ({ resend: vi.fn(), fetch: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mocks.resend };
  },
}));

const message = { subject: "Code", html: "<p>1</p>", text: "1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockResolvedValue(new Response('{"messageId":"1"}', { status: 201 }));
  mocks.resend.mockResolvedValue({ error: null });
  for (const name of ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "RESEND_API_KEY"])
    vi.stubEnv(name, "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sending email", () => {
  it("is off without any settings, or with only half of the Brevo ones", () => {
    expect(isEmailConfigured()).toBe(false);
    vi.stubEnv("BREVO_API_KEY", "test-key");
    expect(isEmailConfigured()).toBe(false);
  });

  it("prefers Brevo when it is set up", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("BREVO_API_KEY", " test-key\n");
    vi.stubEnv("BREVO_SENDER_EMAIL", "club@example.com");
    expect(isEmailConfigured()).toBe(true);
    await sendEmail("dana@example.com", message);
    const [url, init] = mocks.fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.headers["api-key"]).toBe("test-key");
    expect(JSON.parse(init.body)).toEqual({
      sender: { name: "Rotary Connect Israel", email: "club@example.com" },
      to: [{ email: "dana@example.com" }],
      subject: "Code",
      htmlContent: "<p>1</p>",
    });
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it("reports a Brevo refusal without repeating what Brevo said", async () => {
    vi.stubEnv("BREVO_API_KEY", "test-key");
    vi.stubEnv("BREVO_SENDER_EMAIL", "club@example.com");
    mocks.fetch.mockResolvedValue(new Response("dana@example.com refused", { status: 401 }));
    await expect(sendEmail("dana@example.com", message)).rejects.toMatchObject({
      name: "brevo_401",
      message: "Brevo refused the email",
    });
  });

  it("uses Resend otherwise and reports a refusal", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await sendEmail("dana@example.com", message);
    expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.resend.mockResolvedValue({ error: { name: "validation_error" } });
    await expect(sendEmail("dana@example.com", message)).rejects.toMatchObject({
      name: "validation_error",
    });
  });
});
