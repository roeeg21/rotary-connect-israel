/** Every state voice typing can be in, and the only ways to move between them. No browser code. */
import { joinText } from "./transcript";

export const MAX_RECORDING_MS = 120_000;
/** From here on the panel shows how much time is left. */
export const REMAINING_HINT_MS = 20_000;

export type VoiceEngine = "speech" | "recorder";
export type VoiceError =
  | "permission-denied"
  | "no-microphone"
  | "unsupported"
  | "offline"
  | "nothing-heard"
  | "unavailable"
  | "busy"
  | "failed";

export type VoiceState = {
  phase: "idle" | "starting" | "listening" | "transcribing" | "error";
  /** speech: the browser recognises words live. recorder: our server gets a recording. */
  engine: VoiceEngine | null;
  /** The browser's recognition failed, so the person was moved to the recorder. */
  switched: boolean;
  finalText: string;
  interimText: string;
  elapsedMs: number;
  error: VoiceError | null;
  /** The recording is still in memory, so trying again does not mean speaking again. */
  canResend: boolean;
};

export type VoiceEvent =
  | { type: "start"; engine: VoiceEngine }
  | { type: "started" }
  | { type: "heard"; finalText: string; interimText: string }
  | { type: "tick"; elapsedMs: number }
  | { type: "switch" }
  | { type: "stop" }
  | { type: "resend" }
  | { type: "fail"; error: VoiceError; canResend?: boolean }
  | { type: "reset" };

export const IDLE: VoiceState = {
  phase: "idle",
  engine: null,
  switched: false,
  finalText: "",
  interimText: "",
  elapsedMs: 0,
  error: null,
  canResend: false,
};

export const isActive = ({ phase }: VoiceState) =>
  phase === "starting" || phase === "listening" || phase === "transcribing";

/** Events that make no sense in the current state return the same state object. */
export function voiceReducer(state: VoiceState, event: VoiceEvent): VoiceState {
  const { phase } = state;
  switch (event.type) {
    case "start":
      return isActive(state) ? state : { ...IDLE, phase: "starting", engine: event.engine };
    case "started":
      return phase === "starting" ? { ...state, phase: "listening" } : state;
    case "heard":
      return isActive(state)
        ? { ...state, finalText: event.finalText, interimText: event.interimText }
        : state;
    case "tick":
      return phase === "listening" ? { ...state, elapsedMs: event.elapsedMs } : state;
    case "switch":
      return state.engine === "speech" && (phase === "starting" || phase === "listening")
        ? {
            ...IDLE,
            phase: "starting",
            engine: "recorder",
            switched: true,
            finalText: joinText(state.finalText, state.interimText),
          }
        : state;
    case "stop":
      return phase === "listening" ? { ...state, phase: "transcribing" } : state;
    case "resend":
      return phase === "error" && state.canResend
        ? { ...state, phase: "transcribing", error: null, canResend: false }
        : state;
    case "fail":
      return {
        ...state,
        phase: "error",
        interimText: "",
        error: event.error,
        canResend: event.canResend ?? false,
      };
    case "reset":
      return phase === "idle" ? state : IDLE;
  }
}
