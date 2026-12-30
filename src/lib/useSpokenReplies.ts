/** Reads assistant replies aloud with the browser's own voice. Off until the person turns it on. */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { cleanForSpeech, pickVoice, splitForSpeech } from "./voice/speech-output";

const STORAGE_KEY = "rc-spoken-replies";
const listeners = new Set<() => void>();
/** Used when the browser blocks localStorage; the choice then lasts until the page closes. */
let memory = false;

function synthesis(): SpeechSynthesis | undefined {
  return typeof window !== "undefined" && "SpeechSynthesisUtterance" in window
    ? window.speechSynthesis
    : undefined;
}

function isEnabled(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? memory : stored === "on";
  } catch {
    return memory;
  }
}

function setEnabled(enabled: boolean): void {
  memory = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    /* kept in memory */
  }
  for (const listener of listeners) listener();
}

function subscribeToEnabled(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// Browsers load their voices late; asking for them starts the loading.
function subscribeToVoices(listener: () => void): () => void {
  const synth = synthesis();
  synth?.addEventListener?.("voiceschanged", listener);
  return () => synth?.removeEventListener?.("voiceschanged", listener);
}

/** False only when the browser cannot speak, or is known to have no voice for the language. */
function canSpeak(language: "he" | "en"): boolean {
  const synth = synthesis();
  if (!synth) return false;
  const voices = synth.getVoices();
  return !voices.length || !!pickVoice(voices, language);
}

const stop = () => synthesis()?.cancel();
const onServer = () => false;

export function useSpokenReplies(language: "he" | "en") {
  const supported = useSyncExternalStore(subscribeToVoices, () => canSpeak(language), onServer);
  const wanted = useSyncExternalStore(subscribeToEnabled, isEnabled, onServer);
  const enabled = supported && wanted;

  // Also runs on unmount and when the language changes or speech is turned off elsewhere.
  useEffect(() => (enabled ? stop : undefined), [enabled, language]);

  const speak = useCallback(
    (text: string) => {
      const synth = synthesis();
      if (!synth || !enabled) return;
      synth.cancel();
      const voice = pickVoice(synth.getVoices(), language);
      for (const chunk of splitForSpeech(cleanForSpeech(text))) {
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = voice?.lang ?? (language === "he" ? "he-IL" : "en-US");
        if (voice) utterance.voice = voice;
        synth.speak(utterance);
      }
    },
    [enabled, language],
  );

  const toggle = useCallback(() => {
    stop();
    const next = !isEnabled();
    if (next) {
      // iPhones allow speech later only if something was "spoken" during a press.
      const unlock = new SpeechSynthesisUtterance(" ");
      unlock.volume = 0;
      synthesis()?.speak(unlock);
    }
    setEnabled(next);
  }, []);

  return useMemo(
    () => ({ supported, enabled, toggle, speak, stop }),
    [supported, enabled, toggle, speak],
  );
}
