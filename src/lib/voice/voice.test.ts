import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatFromContentType, formatFromSignature, pickRecordingType } from "./audio-format";
import {
  microphoneErrorReason,
  requestErrorReason,
  speechErrorReason,
  startRecorder,
  startSpeech,
} from "./browser-voice";
import { cleanForSpeech, pickVoice, splitForSpeech } from "./speech-output";
import { cleanTranscript, joinSegments, MAX_TRANSCRIPT_CHARS } from "./transcript";
import {
  VoiceRequestError,
  VoiceSession,
  type RecorderHandlers,
  type SpeechHandlers,
  type VoiceDeps,
} from "./voice-session";
import { IDLE, MAX_RECORDING_MS, voiceReducer } from "./voice-state";

const flush = () => vi.advanceTimersByTimeAsync(0);
const recording = new Blob(["synthetic"], { type: "audio/webm" });

function setup(overrides: Partial<VoiceDeps> = {}) {
  const speech: SpeechHandlers[] = [];
  const recorder: RecorderHandlers[] = [];
  const engine = { stop: vi.fn(), cancel: vi.fn() };
  const activeChange = vi.fn<VoiceDeps["onActiveChange"]>();
  const deps = {
    hasSpeech: () => true,
    hasRecorder: () => true,
    isOnline: () => true,
    startSpeech: vi.fn<VoiceDeps["startSpeech"]>((_language, handlers) => {
      speech.push(handlers);
      return engine;
    }),
    startRecorder: vi.fn<VoiceDeps["startRecorder"]>((handlers) => {
      recorder.push(handlers);
      return engine;
    }),
    transcribe: vi.fn<VoiceDeps["transcribe"]>(async () => "from the server"),
    silence: vi.fn(),
    onTranscript: vi.fn(),
    onActiveChange: activeChange,
    ...overrides,
  };
  return { session: new VoiceSession(deps), deps, activeChange, speech, recorder, engine };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("voice states", () => {
  it("ignores events that do not fit the current state", () => {
    expect(voiceReducer(IDLE, { type: "stop" })).toBe(IDLE);
    expect(voiceReducer(IDLE, { type: "started" })).toBe(IDLE);
    expect(voiceReducer(IDLE, { type: "resend" })).toBe(IDLE);
    expect(voiceReducer(IDLE, { type: "heard", finalText: "x", interimText: "" })).toBe(IDLE);
    const starting = voiceReducer(IDLE, { type: "start", engine: "recorder" });
    expect(starting.phase).toBe("starting");
    expect(voiceReducer(starting, { type: "start", engine: "speech" })).toBe(starting);
    expect(voiceReducer(starting, { type: "switch" })).toBe(starting);
  });
});

describe("voice session", () => {
  it("delivers recognised text, including words that never became final", () => {
    const { session, deps, activeChange, speech, engine } = setup();
    session.start("he");
    expect(deps.silence).toHaveBeenCalled();
    expect(deps.onActiveChange).toHaveBeenLastCalledWith(true);
    speech[0]!.onStart();
    speech[0]!.onText("שלום", "אני דנה");
    expect(session.getState()).toMatchObject({ phase: "listening", interimText: "אני דנה" });
    session.stop();
    expect(engine.stop).toHaveBeenCalledOnce();
    speech[0]!.onEnd();
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("שלום אני דנה");
    expect(activeChange.mock.calls).toEqual([[true], [false]]);
    expect(session.getState()).toBe(IDLE);
  });

  it("finishes when the browser never reports the end", () => {
    const { session, deps, speech } = setup();
    session.start("en");
    speech[0]!.onStart();
    speech[0]!.onText("hello", "");
    session.stop();
    vi.advanceTimersByTime(3000);
    speech[0]!.onEnd();
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("hello");
  });

  it("ignores a second start", () => {
    const { session, deps } = setup();
    session.start("he");
    session.start("he");
    expect(deps.startSpeech).toHaveBeenCalledOnce();
  });

  it("discards everything on cancel, even results that arrive later", async () => {
    let answer = (_text: string) => {};
    const { session, deps, recorder, engine } = setup({
      hasSpeech: () => false,
      transcribe: vi.fn(() => new Promise<string>((resolve) => (answer = resolve))),
    });
    session.start("he");
    recorder[0]!.onStart();
    session.cancel();
    expect(engine.cancel).toHaveBeenCalled();
    recorder[0]!.onRecorded(recording);
    expect(deps.transcribe).not.toHaveBeenCalled();

    session.start("he");
    recorder[1]!.onStart();
    session.stop();
    recorder[1]!.onRecorded(recording);
    const signal = vi.mocked(deps.transcribe).mock.calls[0]![2];
    session.cancel();
    expect(signal.aborted).toBe(true);
    answer("late text");
    await flush();
    expect(deps.onTranscript).not.toHaveBeenCalled();
    expect(session.getState()).toBe(IDLE);
    expect(deps.onActiveChange).toHaveBeenLastCalledWith(false);
  });

  it("uses the recorder when the browser has no recognition", async () => {
    const { session, deps, recorder } = setup({ hasSpeech: () => false });
    session.start("en");
    recorder[0]!.onStart();
    session.stop();
    recorder[0]!.onRecorded(recording);
    await flush();
    expect(deps.transcribe).toHaveBeenCalledWith(recording, "en", expect.any(AbortSignal));
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("from the server");
  });

  it("moves to the recorder when recognition fails, and keeps earlier words", async () => {
    const { session, deps, activeChange, speech, recorder } = setup();
    session.start("he");
    speech[0]!.onStart();
    speech[0]!.onText("first words", "");
    speech[0]!.onError("fallback");
    expect(session.getState()).toMatchObject({
      phase: "starting",
      engine: "recorder",
      switched: true,
    });
    recorder[0]!.onStart();
    session.stop();
    recorder[0]!.onRecorded(recording);
    await flush();
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("first words from the server");
    expect(activeChange.mock.calls).toEqual([[true], [false]]);
  });

  it("handles recognition that fails while it is being started", () => {
    const { session, deps } = setup({
      startSpeech: (_language, handlers) => {
        handlers.onError("fallback");
        return { stop: () => {}, cancel: () => {} };
      },
    });
    session.start("he");
    expect(deps.startRecorder).toHaveBeenCalledOnce();
    expect(session.getState().engine).toBe("recorder");
  });

  it("explains when nothing can work", () => {
    const none = setup({ hasSpeech: () => false, hasRecorder: () => false });
    none.session.start("he");
    expect(none.session.getState().error).toBe("unsupported");
    const offline = setup({ isOnline: () => false });
    offline.session.start("he");
    expect(offline.session.getState().error).toBe("offline");
    expect(offline.deps.startSpeech).not.toHaveBeenCalled();
    expect(offline.deps.onActiveChange).not.toHaveBeenCalled();
    const denied = setup();
    denied.session.start("he");
    denied.speech[0]!.onError("permission-denied");
    expect(denied.session.getState().error).toBe("permission-denied");
    expect(denied.deps.startRecorder).not.toHaveBeenCalled();
    const silent = setup();
    silent.session.start("he");
    silent.speech[0]!.onStart();
    silent.speech[0]!.onEnd();
    expect(silent.session.getState().error).toBe("nothing-heard");
  });

  it("sends the same recording again on retry", async () => {
    const transcribe = vi
      .fn<VoiceDeps["transcribe"]>()
      .mockRejectedValueOnce(new VoiceRequestError("unavailable"))
      .mockResolvedValueOnce("second try");
    const { session, deps, recorder } = setup({ hasSpeech: () => false, transcribe });
    session.start("he");
    recorder[0]!.onStart();
    session.stop();
    recorder[0]!.onRecorded(recording);
    await flush();
    expect(session.getState()).toMatchObject({ error: "unavailable", canResend: true });
    session.retry("he");
    await flush();
    expect(deps.startRecorder).toHaveBeenCalledOnce();
    expect(transcribe.mock.calls[1]![0]).toBe(recording);
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("second try");
  });

  it("stops at the longest allowed length", () => {
    const { session, speech, engine } = setup();
    session.start("he");
    speech[0]!.onStart();
    vi.advanceTimersByTime(MAX_RECORDING_MS - 1000);
    expect(session.getState().phase).toBe("listening");
    vi.advanceTimersByTime(1000);
    expect(session.getState()).toMatchObject({
      phase: "transcribing",
      elapsedMs: MAX_RECORDING_MS,
    });
    expect(engine.stop).toHaveBeenCalledOnce();
  });

  it("keeps earlier words when the spoken language changes", () => {
    const { session, deps, speech, engine } = setup();
    session.start("he");
    speech[0]!.onStart();
    speech[0]!.onText("שלום", "");
    session.setLanguage("en");
    expect(engine.cancel).toHaveBeenCalledOnce();
    expect(deps.startSpeech).toHaveBeenLastCalledWith("en", expect.anything());
    speech[0]!.onText("stale", "");
    speech[1]!.onText("hello", "");
    speech[1]!.onEnd();
    expect(deps.onTranscript).toHaveBeenCalledExactlyOnceWith("שלום hello");
  });
});

describe("browser engines", () => {
  const handlers = () => ({ onStart: vi.fn(), onRecorded: vi.fn(), onError: vi.fn() });

  function stubMicrophone() {
    const track = { stop: vi.fn() };
    let allow = () => {};
    const permission = new Promise<unknown>((resolve) => {
      allow = () => resolve({ getTracks: () => [track] });
    });
    class FakeRecorder {
      static isTypeSupported = (type: string) => type === "audio/mp4";
      state = "inactive";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: recording });
        this.onstop?.();
      }
    }
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => permission } });
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    return { track, allow: () => allow() };
  }

  it("turns the microphone off after stop and delivers the recording", async () => {
    const { track, allow } = stubMicrophone();
    const events = handlers();
    const engine = startRecorder(events);
    allow();
    await flush();
    expect(events.onStart).toHaveBeenCalledOnce();
    engine.stop();
    expect(track.stop).toHaveBeenCalled();
    expect(events.onRecorded.mock.calls[0]![0]).toMatchObject({ type: "audio/mp4", size: 9 });
  });

  it("does not send a silent recording", async () => {
    for (const [level, size] of [
      [0.001, 0],
      [0.1, 9],
    ] as const) {
      const { allow } = stubMicrophone();
      const samples = new Float32Array(16_000).fill(level);
      vi.stubGlobal(
        "OfflineAudioContext",
        class {
          decodeAudioData = async () => ({ sampleRate: 16_000, getChannelData: () => samples });
        },
      );
      const events = handlers();
      const engine = startRecorder(events);
      allow();
      await flush();
      engine.stop();
      await vi.waitFor(() => expect(events.onRecorded).toHaveBeenCalledOnce());
      expect(events.onRecorded.mock.calls[0]![0].size).toBe(size);
    }
    vi.stubGlobal("OfflineAudioContext", undefined);
  });

  it("turns the microphone off after cancel, also when permission comes later", async () => {
    const running = stubMicrophone();
    const events = handlers();
    const engine = startRecorder(events);
    running.allow();
    await flush();
    engine.cancel();
    expect(running.track.stop).toHaveBeenCalled();

    const waiting = stubMicrophone();
    startRecorder(events).cancel();
    waiting.allow();
    await flush();
    expect(waiting.track.stop).toHaveBeenCalled();
    expect(events.onStart).toHaveBeenCalledOnce();
    expect(events.onRecorded).not.toHaveBeenCalled();
  });

  it("sets up recognition for the spoken language and reports failures", () => {
    const made: FakeRecognition[] = [];
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult?: (event: unknown) => void;
      onerror?: (event: unknown) => void;
      start = vi.fn();
      stop = vi.fn();
      abort = vi.fn();
      constructor() {
        made.push(this);
      }
    }
    vi.stubGlobal("navigator", { userAgent: "test" });
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    const events = { onStart: vi.fn(), onText: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };
    startSpeech("he", events);
    const [recognition] = made;
    expect(recognition).toMatchObject({ lang: "he-IL", continuous: true, interimResults: true });
    recognition!.onresult!({
      results: [
        { isFinal: true, 0: { transcript: "one " } },
        { isFinal: false, 0: { transcript: " two" } },
      ],
    });
    expect(events.onText).toHaveBeenCalledWith("one", "two");
    recognition!.onerror!({ error: "network" });
    expect(recognition!.abort).toHaveBeenCalled();
    expect(events.onError).toHaveBeenCalledExactlyOnceWith("fallback");
  });

  it("maps failures to what the person can do", () => {
    for (const code of ["network", "service-not-allowed", "language-not-supported"]) {
      expect(speechErrorReason(code)).toBe("fallback");
    }
    expect(speechErrorReason("not-allowed")).toBe("permission-denied");
    expect(speechErrorReason("no-speech")).toBe("ended");
    expect(microphoneErrorReason({ name: "NotAllowedError" })).toBe("permission-denied");
    expect(microphoneErrorReason({ name: "NotFoundError" })).toBe("no-microphone");
    expect([429, 503, 500].map(requestErrorReason)).toEqual(["busy", "unavailable", "failed"]);
  });
});

describe("audio formats", () => {
  const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

  it("recognises formats by their first bytes", () => {
    expect(formatFromSignature(bytes("\x1a\x45\xdf\xa3........"))).toBe("webm");
    expect(formatFromSignature(bytes("OggS........"))).toBe("ogg");
    expect(formatFromSignature(bytes("\0\0\0\x20ftypiso5"))).toBe("mp4");
    expect(formatFromSignature(bytes("RIFF....WAVE"))).toBe("wav");
    expect(formatFromSignature(bytes("RIFF....WEBP"))).toBeUndefined();
    expect(formatFromSignature(bytes("ID3........."))).toBe("mp3");
    expect(formatFromSignature(bytes("\xff\xfb.........."))).toBe("mp3");
    expect(formatFromSignature(bytes("\xff\xf1.........."))).toBeUndefined();
    expect(formatFromSignature(bytes("<html><body>"))).toBeUndefined();
    expect(formatFromSignature(bytes("OggS"))).toBeUndefined();
  });

  it("reads content types and picks a recording type", () => {
    expect(formatFromContentType("audio/webm;codecs=opus")).toBe("webm");
    expect(formatFromContentType("text/html")).toBeUndefined();
    expect(formatFromContentType("constructor")).toBeUndefined();
    expect(formatFromContentType(null)).toBeUndefined();
    expect(pickRecordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingType(() => false)).toBeUndefined();
  });
});

describe("text", () => {
  it("cleans and caps transcripts", () => {
    expect(cleanTranscript("  שלום\u0000 \u202eabc\n\tdef\u200b ")).toBe("שלום abc def");
    expect(cleanTranscript("א".repeat(9000))).toHaveLength(MAX_TRANSCRIPT_CHARS);
  });

  it("joins segments without losing repeated digits", () => {
    expect(joinSegments(["my", "my name", "my name is"], true)).toBe("my name is");
    expect(joinSegments(["05", "0521"], true)).toBe("05 0521");
    expect(joinSegments(["5", "5"], false)).toBe("5 5");
  });

  it("prepares text for reading aloud", () => {
    expect(cleanForSpeech("**שלום** 👋\n- [Dana](https://example.org)")).toBe("שלום. Dana");
    expect(cleanForSpeech("Mail dana@example.org.")).toBe("Mail dana@example.org.");
    const chunks = splitForSpeech(`${"word ".repeat(100)}end. Next one.`, 50);
    expect(chunks.every((chunk) => chunk.length <= 50)).toBe(true);
    expect(chunks.join(" ")).toBe(`${"word ".repeat(100)}end. Next one.`);
    expect(splitForSpeech("")).toEqual([]);
  });

  it("picks a voice for the language", () => {
    const voice = (lang: string, isDefault = false) => ({
      lang,
      default: isDefault,
      localService: true,
    });
    const voices = [voice("en-GB"), voice("iw_IL"), voice("en-US", true)];
    expect(pickVoice(voices, "he")?.lang).toBe("iw_IL");
    expect(pickVoice(voices, "en")?.lang).toBe("en-US");
    expect(pickVoice([voice("fr-FR")], "he")).toBeUndefined();
  });
});
