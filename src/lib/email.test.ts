import { beforeEach, describe, expect, it, vi } from "vitest";
import { isEmailConfigured, sendEmail } from "./email.server";

const mocks = vi.hoisted(() => ({ create: vi.fn(), gmail: vi.fn(), resend: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: mocks.create } }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mocks.resend };
  },
}));

const message = { subject: "Code", html: "<p>1</p>", text: "1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockReturnValue({ sendMail: mocks.gmail });
  mocks.gmail.mockResolvedValue({});
  mocks.resend.mockResolvedValue({ error: null });
  for (const name of ["GMAIL_USER", "GMAIL_APP_PASSWORD", "RESEND_API_KEY"]) vi.stubEnv(name, "");
});

describe("sending email", () => {
  it("is off without any settings, or with only half of the Gmail ones", () => {
    expect(isEmailConfigured()).toBe(false);
    vi.stubEnv("GMAIL_USER", "club@gmail.com");
    expect(isEmailConfigured()).toBe(false);
  });

  it("prefers Gmail and accepts an app password pasted with spaces", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("GMAIL_USER", "club@gmail.com");
    vi.stubEnv("GMAIL_APP_PASSWORD", "abcd efgh ijkl mnop");
    expect(isEmailConfigured()).toBe(true);
    await sendEmail("dana@example.com", message);
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      service: "gmail",
      auth: { user: "club@gmail.com", pass: "abcdefghijklmnop" },
    });
    expect(mocks.gmail.mock.calls[0]?.[0]).toMatchObject({
      from: { address: "club@gmail.com" },
      to: { address: "dana@example.com" },
      subject: "Code",
    });
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it("uses Resend otherwise and reports a refusal", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await sendEmail("dana@example.com", message);
    expect(mocks.gmail).not.toHaveBeenCalled();
    mocks.resend.mockResolvedValue({ error: { name: "validation_error" } });
    await expect(sendEmail("dana@example.com", message)).rejects.toMatchObject({
      name: "validation_error",
    });
  });
});
