/** Runs one press of the microphone from start to text. Browser parts are passed in, so it can be tested. */
import { cleanTranscript, joinText } from "./transcript";
import {
  IDLE,
  isActive,
  MAX_RECORDING_MS,
  voiceReducer,
  type VoiceEngine,
  type VoiceError,
  type VoiceEvent,
  type VoiceState,
} from "./voice-state";

export type SpokenLanguage = "he" | "en";
export type EngineHandle = {
  /** Stops listening but still delivers what was said. */
  stop: () => void;
  /** Stops listening and drops everything. */
  cancel: () => void;
};
export type SpeechHandlers = {
  onStart: () => void;
  onText: (finalText: string, interimText: string) => void;
  onEnd: () => void;
  /** "fallback" means the browser cannot recognise speech here, but recording may still work. */
  onError: (error: VoiceError | "fallback") => void;
};
export type RecorderHandlers = {
  onStart: () => void;
  onRecorded: (recording: Blob) => void;
  onError: (error: VoiceError) => void;
};
export type VoiceDeps = {
  hasSpeech: () => boolean;
  hasRecorder: () => boolean;
  isOnline: () => boolean;
  startSpeech: (language: SpokenLanguage, handlers: SpeechHandlers) => EngineHandle;
  startRecorder: (handlers: RecorderHandlers) => EngineHandle;
  /** Rejects with a VoiceRequestError. */
  transcribe: (recording: Blob, language: SpokenLanguage, signal: AbortSignal) => Promise<string>;
  /** Silences spoken replies so the microphone does not hear them. */
  silence: () => void;
  onTranscript: (text: string) => void;
  onActiveChange: (active: boolean) => void;
};

export class VoiceRequestError extends Error {
  constructor(readonly reason: VoiceError) {
    super(reason);
    this.name = "VoiceRequestError";
  }
}

const TICK_MS = 250;
/** Some browsers never report the end of recognition after being asked to stop. */
const SPEECH_END_TIMEOUT_MS = 2500;

export class VoiceSession {
  private state: VoiceState = IDLE;
  private listeners = new Set<() => void>();
  /** Raised whenever earlier callbacks must no longer count. */
  private run = 0;
  private engine: EngineHandle | undefined;
  private language: SpokenLanguage = "he";
  /** Text from before a language change or a move to the recorder. */
  private prefix = "";
  private recording: Blob | undefined;
  private request: AbortController | undefined;
  private startedAt = 0;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private endTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: VoiceDeps) {}

  getState = (): VoiceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(language: SpokenLanguage): void {
    if (isActive(this.state)) return;
    this.release();
    this.language = language;
    const engine: VoiceEngine | undefined = this.deps.hasSpeech()
      ? "speech"
      : this.deps.hasRecorder()
        ? "recorder"
        : undefined;
    if (!engine) return this.fail("unsupported");
    if (!this.deps.isOnline()) return this.fail("offline");
    this.deps.silence();
    this.dispatch({ type: "start", engine });
    this.launch(engine);
  }

  stop(): void {
    if (this.state.phase === "starting") return this.cancel();
    if (this.state.phase !== "listening") return;
    this.dispatch({ type: "stop" });
    clearInterval(this.ticker);
    if (this.state.engine === "speech") {
      this.endTimer = setTimeout(() => this.finishSpeech(), SPEECH_END_TIMEOUT_MS);
    }
    this.engine?.stop();
  }

  /** Drops the recording and its text. Also closes an error message. */
  cancel(): void {
    this.release();
    this.dispatch({ type: "reset" });
  }

  /** Sends the kept recording again when there is one, otherwise listens again. */
  retry(language: SpokenLanguage): void {
    if (this.state.phase !== "error") return;
    if (!this.state.canResend || !this.recording) return this.start(language);
    this.language = language;
    this.dispatch({ type: "resend" });
    void this.send(this.recording);
  }

  setLanguage(language: SpokenLanguage): void {
    if (language === this.language) return;
    this.language = language;
    const { phase, engine, finalText, interimText } = this.state;
    // The recorder only needs the language when the recording is sent.
    if (engine !== "speech" || (phase !== "starting" && phase !== "listening")) return;
    this.prefix = joinText(finalText, interimText);
    this.dispatch({ type: "heard", finalText: this.prefix, interimText: "" });
    this.launch("speech");
  }

  private launch(kind: VoiceEngine): void {
    this.engine?.cancel();
    this.engine = undefined;
    const run = ++this.run;
    const current =
      <Args extends unknown[]>(handler: (...args: Args) => void) =>
      (...args: Args) => {
        if (run === this.run) handler(...args);
      };
    const onStart = current(() => this.listening());
    const handle =
      kind === "speech"
        ? this.deps.startSpeech(this.language, {
            onStart,
            onText: current((finalText: string, interimText: string) =>
              this.dispatch({
                type: "heard",
                finalText: joinText(this.prefix, finalText),
                interimText,
              }),
            ),
            onEnd: current(() => this.finishSpeech()),
            onError: current((error: VoiceError | "fallback") => this.speechFailed(error)),
          })
        : this.deps.startRecorder({
            onStart,
            onRecorded: current((recording: Blob) => this.recorded(recording)),
            onError: current((error: VoiceError) => {
              // Words heard before the move to the recorder are worth keeping.
              if (this.prefix) this.deliver(this.prefix);
              else this.fail(error);
            }),
          });
    // The engine may already have failed while starting.
    if (run === this.run) this.engine = handle;
    else handle.cancel();
  }

  private listening(): void {
    if (this.state.phase !== "starting") return;
    this.dispatch({ type: "started" });
    this.startedAt = Date.now();
    clearInterval(this.ticker);
    this.ticker = setInterval(() => {
      const elapsedMs = Math.min(Date.now() - this.startedAt, MAX_RECORDING_MS);
      this.dispatch({ type: "tick", elapsedMs });
      if (elapsedMs >= MAX_RECORDING_MS) this.stop();
    }, TICK_MS);
  }

  private finishSpeech(): void {
    this.deliver(joinText(this.state.finalText, this.state.interimText));
  }

  private speechFailed(error: VoiceError | "fallback"): void {
    const heard = joinText(this.state.finalText, this.state.interimText);
    if (error !== "fallback") {
      if (heard) this.deliver(heard);
      else this.fail(error);
    } else if (this.state.phase === "transcribing") {
      if (heard) this.deliver(heard);
      else this.fail("failed");
    } else if (!this.deps.isOnline() || !this.deps.hasRecorder()) {
      if (heard) this.deliver(heard);
      else this.fail(this.deps.isOnline() ? "unsupported" : "offline");
    } else {
      clearInterval(this.ticker);
      this.dispatch({ type: "switch" });
      this.prefix = this.state.finalText;
      this.launch("recorder");
    }
  }

  private recorded(recording: Blob): void {
    // The recorder also stops by itself when the microphone is unplugged.
    this.dispatch({ type: "stop" });
    clearInterval(this.ticker);
    this.engine = undefined;
    if (!recording.size) return this.deliver(this.prefix);
    this.recording = recording;
    void this.send(recording);
  }

  private async send(recording: Blob): Promise<void> {
    const run = ++this.run;
    const request = (this.request = new AbortController());
    try {
      const text = await this.deps.transcribe(recording, this.language, request.signal);
      if (run === this.run) this.deliver(joinText(this.prefix, text));
    } catch (error) {
      if (run !== this.run) return;
      const reason = error instanceof VoiceRequestError ? error.reason : "failed";
      if (reason === "unavailable" && this.prefix) return this.deliver(this.prefix);
      this.dispatch({ type: "fail", error: reason, canResend: reason !== "unsupported" });
    }
  }

  private deliver(spoken: string): void {
    const text = cleanTranscript(spoken);
    if (!text) return this.fail("nothing-heard");
    this.release();
    this.deps.onTranscript(text);
    this.dispatch({ type: "reset" });
  }

  private fail(error: VoiceError): void {
    this.release();
    this.dispatch({ type: "fail", error });
  }

  /** Turns the microphone off and forgets everything that was captured. */
  private release(): void {
    this.run++;
    clearInterval(this.ticker);
    clearTimeout(this.endTimer);
    this.engine?.cancel();
    this.engine = undefined;
    this.request?.abort();
    this.request = undefined;
    this.recording = undefined;
    this.prefix = "";
  }

  private dispatch(event: VoiceEvent): void {
    const before = this.state;
    this.state = voiceReducer(before, event);
    if (this.state === before) return;
    for (const listener of this.listeners) listener();
    if (isActive(before) !== isActive(this.state)) this.deps.onActiveChange(isActive(this.state));
  }
}
