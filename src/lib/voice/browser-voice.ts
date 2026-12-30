/** The browser side of voice typing: speech recognition, recording and sending the recording. */
import { pickRecordingType } from "./audio-format";
import { joinSegments } from "./transcript";
import type { VoiceError } from "./voice-state";
import {
  VoiceRequestError,
  type EngineHandle,
  type RecorderHandlers,
  type SpeechHandlers,
  type SpokenLanguage,
} from "./voice-session";

// TypeScript's DOM types do not include speech recognition.
type RecognitionResult = { isFinal: boolean; 0?: { transcript: string } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

const LOCALES: Record<SpokenLanguage, string> = { he: "he-IL", en: "en-US" };
const REQUEST_TIMEOUT_MS = 60_000;

function recognitionConstructor(): RecognitionConstructor | undefined {
  const scope = globalThis as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export const hasSpeech = () => !!recognitionConstructor();

const recordingType = () =>
  typeof MediaRecorder === "undefined"
    ? undefined
    : pickRecordingType((type) => MediaRecorder.isTypeSupported(type));

export const hasRecorder = () =>
  typeof navigator.mediaDevices?.getUserMedia === "function" && !!recordingType();

/** What a SpeechRecognition error code means for the person. "ended" keeps whatever was heard. */
export function speechErrorReason(code: string): VoiceError | "fallback" | "ended" {
  switch (code) {
    case "not-allowed":
      return "permission-denied";
    case "audio-capture":
      return "no-microphone";
    case "no-speech":
    case "aborted":
      return "ended";
    default:
      // network, service-not-allowed, language-not-supported and anything new
      return "fallback";
  }
}

export function startSpeech(language: SpokenLanguage, handlers: SpeechHandlers): EngineHandle {
  const Constructor = recognitionConstructor();
  if (!Constructor) {
    handlers.onError("fallback");
    return { stop: () => {}, cancel: () => {} };
  }
  const recognition = new Constructor();
  const cumulative = /android/i.test(navigator.userAgent);
  const detach = () => {
    recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
  };
  recognition.lang = LOCALES[language];
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onstart = handlers.onStart;
  recognition.onresult = ({ results }) => {
    const all = Array.from(results);
    const text = (isFinal: boolean) =>
      all.filter((item) => item.isFinal === isFinal).map((item) => item[0]?.transcript ?? "");
    handlers.onText(joinSegments(text(true), cumulative), text(false).join("").trim());
  };
  recognition.onerror = ({ error }) => {
    const reason = speechErrorReason(error);
    if (reason === "ended") return; // onend follows
    detach();
    recognition.abort();
    handlers.onError(reason);
  };
  recognition.onend = () => {
    detach();
    handlers.onEnd();
  };
  try {
    recognition.start();
  } catch {
    detach();
    handlers.onError("fallback");
  }
  return {
    stop: () => recognition.stop(),
    cancel: () => {
      detach();
      recognition.abort();
    },
  };
}

export function microphoneErrorReason(error: unknown): VoiceError {
  switch ((error as { name?: string } | undefined)?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "permission-denied";
    case "NotFoundError":
    case "NotReadableError":
    case "OverconstrainedError":
      return "no-microphone";
    default:
      return "failed";
  }
}

/** Below this loudness in every 50 ms piece there is no speech, only a quiet room. */
const SPEECH_LEVEL = 0.004;

export function isQuiet(samples: Float32Array, sampleRate: number): boolean {
  const size = Math.max(1, Math.round(sampleRate / 20));
  for (let start = 0; start < samples.length; start += size) {
    const piece = samples.subarray(start, start + size);
    const energy = piece.reduce((sum, sample) => sum + sample * sample, 0) / piece.length;
    if (Math.sqrt(energy) > SPEECH_LEVEL) return false;
  }
  return true;
}

/** AI models invent words for silent recordings. When in doubt the recording counts as speech. */
async function isSilent(recording: Blob): Promise<boolean> {
  try {
    const context = new OfflineAudioContext(1, 1, 16_000);
    const audio = await context.decodeAudioData(await recording.arrayBuffer());
    return isQuiet(audio.getChannelData(0), audio.sampleRate);
  } catch {
    return false;
  }
}

export function startRecorder(handlers: RecorderHandlers): EngineHandle {
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let cancelled = false;
  const stopTracks = () => stream?.getTracks().forEach((track) => track.stop());
  const cancel = () => {
    cancelled = true;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stopTracks();
  };

  const begin = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      // The person may have cancelled while the browser was asking for permission.
      if (cancelled) return stopTracks();
      const mimeType = recordingType();
      if (!mimeType) throw new Error("No recording format");
      recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48_000 });
      const parts: Blob[] = [];
      recorder.ondataavailable = ({ data }) => {
        if (data.size) parts.push(data);
      };
      recorder.onerror = () => {
        if (cancelled) return;
        cancel();
        handlers.onError("failed");
      };
      recorder.onstop = () => {
        stopTracks();
        if (cancelled) return;
        const recording = new Blob(parts, { type: mimeType });
        if (typeof OfflineAudioContext === "undefined") return handlers.onRecorded(recording);
        // An empty recording is reported as "nothing heard" without sending anything.
        void isSilent(recording).then((silent) => {
          if (!cancelled)
            handlers.onRecorded(silent ? new Blob([], { type: mimeType }) : recording);
        });
      };
      recorder.start();
      handlers.onStart();
    } catch (error) {
      if (cancelled) return stopTracks();
      cancel();
      handlers.onError(microphoneErrorReason(error));
    }
  };
  void begin();

  return {
    stop: () => {
      if (recorder && recorder.state !== "inactive") recorder.stop();
      stopTracks();
    },
    cancel,
  };
}

export function requestErrorReason(status: number): VoiceError {
  if (status === 429) return "busy";
  if (status === 503) return "unavailable";
  if (status === 415) return "unsupported";
  if (status === 400) return "nothing-heard";
  return "failed";
}

export async function transcribe(
  recording: Blob,
  language: SpokenLanguage,
  signal: AbortSignal,
): Promise<string> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  const abort = () => timeout.abort();
  signal.addEventListener("abort", abort);
  try {
    const response = await fetch(`/api/voice/transcribe?language=${language}`, {
      method: "POST",
      headers: { "Content-Type": recording.type },
      body: recording,
      signal: timeout.signal,
    });
    if (!response.ok) throw new VoiceRequestError(requestErrorReason(response.status));
    const { text } = (await response.json()) as { text?: unknown };
    return typeof text === "string" ? text : "";
  } catch (error) {
    if (error instanceof VoiceRequestError) throw error;
    throw new VoiceRequestError(navigator.onLine ? "failed" : "offline");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
