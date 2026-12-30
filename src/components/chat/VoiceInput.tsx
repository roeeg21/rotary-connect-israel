import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Loader2, Mic, Square } from "lucide-react";

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  hasRecorder,
  hasSpeech,
  startRecorder,
  startSpeech,
  transcribe,
} from "@/lib/voice/browser-voice";
import { VoiceSession, type SpokenLanguage } from "@/lib/voice/voice-session";
import {
  IDLE,
  isActive,
  MAX_RECORDING_MS,
  REMAINING_HINT_MS,
  type VoiceError,
} from "@/lib/voice/voice-state";

export type VoiceInputProps = {
  language: "he" | "en";
  disabled?: boolean | undefined;
  /** Text the person may still edit before sending. */
  onTranscript: (text: string) => void;
  /** True from pressing the microphone until the transcript arrives or recording is cancelled. */
  onActiveChange?: ((active: boolean) => void) | undefined;
};

type Text = {
  button: string;
  starting: string;
  listening: string;
  transcribing: string;
  switched: string;
  recorderHint: string;
  remaining: (seconds: number) => string;
  stop: string;
  cancel: string;
  close: string;
  retry: string;
  spokenLanguage: string;
  disclosure: string;
  typeInstead: string;
  errors: Record<VoiceError, string>;
};

const TEXT: Record<"he" | "en", Text> = {
  he: {
    button: "הקלטה קולית",
    starting: "מפעילים את המיקרופון. אם הדפדפן מבקש, אשרו גישה.",
    listening: "מקשיבים",
    transcribing: "הופכים את הדיבור לטקסט...",
    switched: "עברנו להקלטה רגילה. אמרו שוב את מה שעוד לא מופיע כאן.",
    recorderHint: "הטקסט יופיע אחרי שתסיימו.",
    remaining: (seconds) => `נשארו ${seconds} שניות`,
    stop: "סיום",
    cancel: "ביטול",
    close: "סגירה",
    retry: "ניסיון נוסף",
    spokenLanguage: "שפת הדיבור",
    disclosure:
      "שירות הדיבור של הדפדפן או של ספק הבינה המלאכותית שלנו הופך את הדיבור לטקסט. איננו שומרים הקלטות.",
    typeInstead: "אפשר גם להקליד את התשובה.",
    errors: {
      "permission-denied": "אין גישה למיקרופון. אשרו אותו לאתר הזה בהגדרות הדפדפן ונסו שוב.",
      "no-microphone": "לא מצאנו מיקרופון פנוי. בדקו שהוא מחובר ושאף אפליקציה אחרת לא משתמשת בו.",
      unsupported: "הדפדפן הזה לא תומך בהקלטה קולית. נסו דפדפן מעודכן אחר.",
      offline: "אין חיבור לאינטרנט. התחברו ונסו שוב.",
      "nothing-heard": "לא שמענו דיבור. התקרבו למיקרופון ונסו שוב.",
      unavailable: "הקלטה קולית לא זמינה כרגע. נסו שוב מאוחר יותר.",
      busy: "היו יותר מדי הקלטות בזמן קצר. חכו כמה דקות ונסו שוב.",
      failed: "לא הצלחנו להפוך את הדיבור לטקסט. נסו שוב.",
    },
  },
  en: {
    button: "Voice input",
    starting: "Turning on the microphone. If your browser asks, allow access.",
    listening: "Listening",
    transcribing: "Turning speech into text...",
    switched: "We switched to a regular recording. Please repeat anything not shown here.",
    recorderHint: "The text appears after you finish.",
    remaining: (seconds) => `${seconds} seconds left`,
    stop: "Done",
    cancel: "Cancel",
    close: "Close",
    retry: "Try again",
    spokenLanguage: "Spoken language",
    disclosure:
      "Your browser's or our AI provider's speech service turns speech into text. We do not keep recordings.",
    typeInstead: "You can also type your answer.",
    errors: {
      "permission-denied":
        "The microphone is blocked. Allow it for this site in your browser settings, then try again.",
      "no-microphone":
        "We could not find a free microphone. Check that it is connected and not used by another app.",
      unsupported: "This browser does not support voice input. Try another up-to-date browser.",
      offline: "There is no internet connection. Connect and try again.",
      "nothing-heard": "We did not hear any speech. Move closer to the microphone and try again.",
      unavailable: "Voice input is not available right now. Try again later.",
      busy: "Too many recordings in a short time. Wait a few minutes and try again.",
      failed: "We could not turn the speech into text. Please try again.",
    },
  },
};

const SPOKEN_LANGUAGES: { value: SpokenLanguage; label: string }[] = [
  { value: "he", label: "עברית" },
  { value: "en", label: "English" },
];
const DISCLOSURE_KEY = "rc-voice-explained";

function wasExplained(): boolean {
  try {
    return localStorage.getItem(DISCLOSURE_KEY) === "yes";
  } catch {
    return false;
  }
}

function rememberExplained(): void {
  try {
    localStorage.setItem(DISCLOSURE_KEY, "yes");
  } catch {
    /* the explanation is shown again next time */
  }
}

function formatTime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

export function VoiceInput({ language, disabled, onTranscript, onActiveChange }: VoiceInputProps) {
  const callbacks = useRef({ onTranscript, onActiveChange });
  useEffect(() => {
    callbacks.current = { onTranscript, onActiveChange };
  });

  const [session] = useState(
    () =>
      new VoiceSession({
        hasSpeech,
        hasRecorder,
        isOnline: () => navigator.onLine,
        startSpeech,
        startRecorder,
        transcribe,
        silence: () => window.speechSynthesis?.cancel(),
        onTranscript: (text) => {
          rememberExplained();
          callbacks.current.onTranscript(text);
        },
        onActiveChange: (active) => callbacks.current.onActiveChange?.(active),
      }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, () => IDLE);
  const [chosenLanguage, setChosenLanguage] = useState<SpokenLanguage>();
  const [explain, setExplain] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    const onHidden = () => {
      // Keep what was said, but never listen in the background.
      if (document.visibilityState === "hidden") session.stop();
    };
    const onPageHide = () => session.cancel();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      session.cancel();
    };
  }, [session]);

  const text = TEXT[language];
  const spoken = chosenLanguage ?? language;
  const { phase, error } = state;
  const active = isActive(state);
  const listening = phase === "listening";
  const open = phase !== "idle";
  const remainingMs = MAX_RECORDING_MS - state.elapsedMs;
  const heard = state.finalText || state.interimText;

  useEffect(() => {
    // The button that was just pressed can disappear, which would leave the keyboard nowhere.
    if (open && document.activeElement === document.body) panelRef.current?.focus();
  }, [open, phase]);

  const start = () => {
    returnFocus.current = false;
    setExplain(!wasExplained());
    session.start(spoken);
  };
  const cancel = () => {
    returnFocus.current = true;
    session.cancel();
  };
  const chooseLanguage = (value: SpokenLanguage) => {
    setChosenLanguage(value);
    session.setLanguage(value);
  };

  const status = error
    ? `${text.errors[error]} ${text.typeInstead}`
    : phase === "starting"
      ? state.switched
        ? text.switched
        : text.starting
      : listening
        ? remainingMs <= REMAINING_HINT_MS
          ? text.remaining(REMAINING_HINT_MS / 1000)
          : text.listening
        : phase === "transcribing"
          ? text.transcribing
          : "";

  return (
    <Popover open={open}>
      <PopoverAnchor asChild>
        <span className="relative inline-flex shrink-0">
          <button
            ref={buttonRef}
            type="button"
            onClick={() => (active ? session.stop() : start())}
            disabled={phase === "transcribing" || (disabled && !active)}
            aria-pressed={active}
            aria-label={text.button}
            title={text.button}
            className={cn(
              "flex size-11 items-center justify-center rounded-md transition-colors duration-200",
              FOCUS,
              "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
              active
                ? "bg-destructive text-destructive-foreground"
                : "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]",
            )}
          >
            {phase === "transcribing" ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : active ? (
              <Square className="size-4 fill-current" aria-hidden />
            ) : (
              <Mic className="size-5" aria-hidden />
            )}
          </button>
          {/* Always on the page, so screen readers notice when it changes. */}
          <span className="sr-only" role="status">
            {status}
          </span>
        </span>
      </PopoverAnchor>

      <PopoverContent
        ref={panelRef}
        side="top"
        align="end"
        sideOffset={12}
        collisionPadding={12}
        dir={language === "he" ? "rtl" : "ltr"}
        lang={language}
        aria-label={text.button}
        onInteractOutside={(event) => {
          // A stray tap beside the panel must not throw away a recording.
          event.preventDefault();
          if (error) session.cancel();
        }}
        onEscapeKeyDown={cancel}
        onCloseAutoFocus={(event) => {
          // After a transcript the chat moves focus to the text field itself.
          event.preventDefault();
          if (returnFocus.current) buttonRef.current?.focus();
        }}
        className="w-[min(22rem,calc(100vw-1.5rem))] space-y-3 border-border text-start text-sm shadow-raised"
      >
        {error ? (
          <p className="leading-relaxed">
            <span className="font-semibold">{text.errors[error]}</span> {text.typeInstead}
          </p>
        ) : (
          <>
            <div className="flex min-h-6 items-center gap-2">
              {listening && (
                <span
                  className="size-2.5 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse"
                  aria-hidden
                />
              )}
              <span className="font-semibold">
                {listening
                  ? text.listening
                  : phase === "transcribing"
                    ? text.transcribing
                    : text.starting}
              </span>
              {listening && (
                <span className="ms-auto tabular-nums text-muted-foreground" dir="ltr">
                  {formatTime(state.elapsedMs)}
                </span>
              )}
            </div>
            {listening && remainingMs <= REMAINING_HINT_MS && (
              <p className="font-semibold text-destructive">
                {text.remaining(Math.ceil(remainingMs / 1000))}
              </p>
            )}
            {state.switched && phase !== "transcribing" && <Note>{text.switched}</Note>}
            {listening && state.engine === "recorder" && <Note>{text.recorderHint}</Note>}
            {heard && (
              <p
                className="max-h-24 overflow-y-auto rounded-md bg-secondary px-3 py-2 leading-relaxed [overflow-wrap:anywhere]"
                dir="auto"
              >
                {state.finalText} <span className="text-muted-foreground">{state.interimText}</span>
              </p>
            )}
            {phase !== "transcribing" && (
              <div
                role="group"
                aria-label={text.spokenLanguage}
                className="flex items-center gap-2"
              >
                <span className="text-xs font-semibold text-muted-foreground" aria-hidden>
                  {text.spokenLanguage}
                </span>
                {SPOKEN_LANGUAGES.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    lang={value}
                    aria-pressed={spoken === value}
                    onClick={() => chooseLanguage(value)}
                    className={cn(
                      "h-11 rounded-md border px-3 transition-colors",
                      FOCUS,
                      spoken === value
                        ? "border-primary bg-primary-soft font-semibold"
                        : "border-border hover:bg-secondary",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <div className="flex gap-2">
          {listening && (
            <PanelButton primary onClick={() => session.stop()}>
              {text.stop}
            </PanelButton>
          )}
          {error && error !== "unsupported" && (
            <PanelButton primary onClick={() => session.retry(spoken)}>
              {text.retry}
            </PanelButton>
          )}
          <PanelButton onClick={cancel}>{error ? text.close : text.cancel}</PanelButton>
        </div>

        {explain && !error && <Note>{text.disclosure}</Note>}
      </PopoverContent>
    </Popover>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

function PanelButton({
  primary,
  onClick,
  children,
}: {
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-11 flex-1 rounded-md px-4 font-semibold transition-colors",
        FOCUS,
        primary
          ? "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]"
          : "border border-border hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}
