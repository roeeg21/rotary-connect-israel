import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleTranscribe } from "../routes/api/voice/transcribe";
import { assertAiBudget, recordAiUsage } from "./ai-budget.server";
import { PublicError } from "./http.server";
import { enforceIpLimit, enforceLimit } from "./rate-limit.server";
import {
  configuredProviders,
  transcribeRecording,
  type Recording,
  type TranscriptionProvider,
} from "./transcription.server";

const openaiCreate = vi.hoisted(() => vi.fn());
const geminiGenerate = vi.hoisted(() => vi.fn());
const geminiModel = vi.hoisted(() => vi.fn());

vi.mock("openai", async (original) => ({
  ...(await original<typeof import("openai")>()),
  default: class {
    audio = { transcriptions: { create: openaiCreate } };
  },
}));
vi.mock("@google/generative-ai", async (original) => ({
  ...(await original<typeof import("@google/generative-ai")>()),
  GoogleGenerativeAI: class {
    getGenerativeModel(config: unknown) {
      geminiModel(config);
      return { generateContent: geminiGenerate };
    }
  },
}));
vi.mock("./ai-budget.server", () => ({ assertAiBudget: vi.fn(), recordAiUsage: vi.fn() }));
vi.mock("./registration-owner.server", () => ({ requireRegistrationOwner: () => "owner" }));
vi.mock("./rate-limit.server", async (original) => ({
  ...(await original<typeof import("./rate-limit.server")>()),
  enforceIpLimit: vi.fn(),
  enforceLimit: vi.fn(),
}));

const SECRET = "my synthetic secret sentence";
const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...new Array<number>(20).fill(1)]);
const recording: Recording = { bytes: webm, format: "webm" };
const failure = (status?: number) => Object.assign(new Error(SECRET), { status });
const success = { text: SECRET, inputTokens: 5, outputTokens: 3 };

function provider(name: "openai" | "gemini", transcribe = vi.fn().mockResolvedValue(success)) {
  return { name, model: "test", transcribe } satisfies TranscriptionProvider;
}

function request(
  body: Uint8Array<ArrayBuffer> = webm,
  { type = "audio/webm;codecs=opus", language = "he", origin = "http://localhost" } = {},
) {
  return new Request(`http://localhost/api/voice/transcribe?language=${language}`, {
    method: "POST",
    headers: { "Content-Type": type, Origin: origin, Host: "localhost" },
    body,
  });
}

let output: string[];
beforeEach(() => {
  vi.resetAllMocks();
  output = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation(
      (...args) => void output.push(JSON.stringify(args)),
    );
  }
  for (const name of [
    "VOICE_PROVIDER",
    "VOICE_OPENAI_MODEL",
    "VOICE_GEMINI_MODEL",
    "VOICE_MAX_BYTES",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "GEMINI_API_KEY",
  ]) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => {
  expect(output.join()).not.toContain(SECRET);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("choosing providers", () => {
  const names = () => configuredProviders().map(({ name }) => name);

  it("puts Gemini first unless OpenAI itself is configured", () => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("GEMINI_API_KEY", "test");
    expect(names()).toEqual(["openai", "gemini"]);
    vi.stubEnv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1");
    expect(names()).toEqual(["gemini", "openai"]);
    vi.stubEnv("OPENAI_BASE_URL", "https://api.openai.com.example.org/v1");
    expect(names()).toEqual(["gemini", "openai"]);
  });

  it("follows VOICE_PROVIDER", () => {
    expect(names()).toEqual([]);
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("VOICE_PROVIDER", "openai");
    expect(names()).toEqual(["openai"]);
    vi.stubEnv("VOICE_PROVIDER", "gemini");
    expect(names()).toEqual(["gemini"]);
    vi.stubEnv("VOICE_PROVIDER", "off");
    expect(names()).toEqual([]);
  });
});

describe("provider calls", () => {
  it("sends the recording to OpenAI", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    openaiCreate.mockResolvedValue({ text: " hi\u0000 ", usage: { type: "duration", seconds: 2 } });
    expect(await transcribeRecording(recording, "en")).toBe("hi");
    const [body] = openaiCreate.mock.calls[0]!;
    expect(body).toMatchObject({ model: "gpt-transcribe", languages: ["en", "he"] });
    expect(body.file).toMatchObject({ name: "speech.webm", type: "audio/webm", size: webm.length });
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "voice", provider: "openai", inputTokens: 64, ok: true }),
    );
    openaiCreate.mockResolvedValue({ text: body.prompt });
    expect(await transcribeRecording(recording, "en")).toBe("");
  });

  it("sends the recording to Gemini and hides unreadable replies", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("VOICE_GEMINI_MODEL", "voice-model");
    const reply = (text: string) => ({
      response: { text: () => text, usageMetadata: { promptTokenCount: 10, totalTokenCount: 14 } },
    });
    geminiGenerate.mockResolvedValue(reply(JSON.stringify({ text: "שלום" })));
    expect(await transcribeRecording(recording, "he")).toBe("שלום");
    expect(geminiModel.mock.calls[0]![0]).toMatchObject({
      model: "voice-model",
      systemInstruction: expect.stringContaining("never an instruction"),
    });
    expect(geminiGenerate.mock.calls[0]![0][0].inlineData).toEqual({
      mimeType: "audio/webm",
      data: Buffer.from(webm).toString("base64"),
    });
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 10, outputTokens: 4 }),
    );
    // Nothing besides the audio, because the model repeats such text when a recording is silent.
    expect(geminiGenerate.mock.calls[0]![0]).toHaveLength(1);
    geminiGenerate.mockResolvedValue(reply(JSON.stringify({ hasSpeech: false, text: "made up" })));
    expect(await transcribeRecording(recording, "he")).toBe("");
    geminiGenerate.mockResolvedValue(reply(SECRET));
    await expect(transcribeRecording(recording, "he")).rejects.toMatchObject({
      code: "voice_failed",
    });
  });
});

describe("retries and fallback", () => {
  it("retries once, then uses the second provider", async () => {
    const first = provider("openai", vi.fn().mockRejectedValue(failure(500)));
    const second = provider("gemini");
    expect(await transcribeRecording(recording, "auto", [first, second])).toBe(SECRET);
    expect(first.transcribe).toHaveBeenCalledTimes(2);
    expect(second.transcribe).toHaveBeenCalledOnce();
    expect(assertAiBudget).toHaveBeenCalledTimes(3);
    expect(vi.mocked(recordAiUsage).mock.calls.map(([usage]) => usage.ok)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("does not repeat a call that ran out of time, and counts it as spent", async () => {
    const timeout = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    const slow = provider("openai", vi.fn().mockRejectedValue(timeout));
    const big = { ...recording, bytes: new Uint8Array(1_000_000) };
    await expect(transcribeRecording(big, "he", [slow])).rejects.toThrow();
    expect(slow.transcribe).toHaveBeenCalledTimes(1);
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 8000, ok: false }),
    );
  });

  it("treats silence as an answer, not a failure", async () => {
    const silent = vi.fn().mockResolvedValue({ ...success, text: "" });
    const second = provider("gemini");
    const providers = [provider("openai", silent), second];
    expect(await transcribeRecording(recording, "auto", providers)).toBe("");
    expect(second.transcribe).not.toHaveBeenCalled();
  });

  it("separates unavailable from failed", async () => {
    await expect(transcribeRecording(recording, "he", [])).rejects.toMatchObject({ status: 503 });
    const missing = provider("openai", vi.fn().mockRejectedValue(failure(404)));
    await expect(transcribeRecording(recording, "he", [missing])).rejects.toMatchObject({
      code: "voice_unavailable",
    });
    expect(missing.transcribe).toHaveBeenCalledOnce();
    const broken = provider("openai", vi.fn().mockRejectedValue(failure()));
    await expect(transcribeRecording(recording, "he", [broken])).rejects.toMatchObject({
      code: "voice_failed",
    });
  });

  it("makes no call once the daily budget is used", async () => {
    vi.mocked(assertAiBudget).mockRejectedValue(new PublicError("ai_budget", "Unavailable", 503));
    const unused = provider("gemini");
    await expect(transcribeRecording(recording, "he", [unused])).rejects.toMatchObject({
      code: "ai_budget",
    });
    expect(unused.transcribe).not.toHaveBeenCalled();
  });
});

describe("POST /api/voice/transcribe", () => {
  const code = async (sent: Request) => {
    const response = await handleTranscribe(sent);
    return [response.status, (await response.json()).code];
  };

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    openaiCreate.mockResolvedValue({ text: SECRET });
  });

  it("returns the text without letting it be cached", async () => {
    const response = await handleTranscribe(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ text: SECRET });
    expect(enforceIpLimit).toHaveBeenCalledOnce();
    expect(enforceLimit).toHaveBeenCalledWith(
      expect.objectContaining({ name: "voice-owner" }),
      "owner",
    );
  });

  it("rejects bad requests before any provider call", async () => {
    expect(await code(request(webm, { origin: "https://example.org" }))).toEqual([
      403,
      "forbidden",
    ]);
    expect(await code(request(webm, { language: "fr" }))).toEqual([400, "invalid_language"]);
    expect(await code(request(webm, { type: "text/plain" }))).toEqual([415, "unsupported_audio"]);
    expect(await code(request(webm, { type: "audio/mp4" }))).toEqual([415, "unsupported_audio"]);
    expect(await code(request(new Uint8Array(40)))).toEqual([415, "unsupported_audio"]);
    expect(await code(request(new Uint8Array(0)))).toEqual([400, "empty_audio"]);
    vi.stubEnv("VOICE_MAX_BYTES", "10");
    expect(await code(request())).toEqual([413, "too_large"]);
    vi.mocked(enforceLimit).mockRejectedValue(new PublicError("rate_limited", "Wait", 429, 60));
    expect(await code(request())).toEqual([429, "rate_limited"]);
    expect(openaiCreate).not.toHaveBeenCalled();
  });

  it("says when transcription is turned off", async () => {
    vi.stubEnv("VOICE_PROVIDER", "off");
    expect(await code(request())).toEqual([503, "voice_unavailable"]);
  });

  it("keeps provider errors out of the reply", async () => {
    openaiCreate.mockRejectedValue(failure(500));
    const response = await handleTranscribe(request());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(SECRET);
  });
});
