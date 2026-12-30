import { useCallback, useEffect, useRef, useState } from "react";
import {
  createInitialState,
  createMessage,
  getRegistrationGreeting,
  type ChatMessage,
  type ChatResponse,
  type ConversationState,
  type QuickReply,
} from "./conversation";
import type { Result } from "./server-result";
import { redactSensitive } from "./redaction";
import { generateId } from "./utils";

const STORAGE_KEY = "rotary-chat-session";
const MAX_LOCAL_MESSAGES = 40;

type TurnReply = Omit<ChatResponse, "state"> & {
  state: ConversationState;
  saved?: boolean | undefined;
};

/**
 * What this browser remembers. Once the server has the chat, only its id is kept here; the answers
 * themselves stay in the browser only while the server could not save them.
 */
type StoredChat = { sessionId?: string; state?: ConversationState; messages?: ChatMessage[] };

export type ConversationServices = {
  send: (message: string, state: ConversationState) => Promise<Result<TurnReply>>;
  edit: (
    path: string,
    value: string,
    state: ConversationState,
  ) => Promise<Result<{ state: ConversationState; saved: boolean }>>;
  resume: () => Promise<Result<{ state: ConversationState; messages: ChatMessage[] } | null>>;
  discard: (sessionId: string) => Promise<unknown>;
};

type Options = {
  language: "he" | "en";
  services: ConversationServices;
  /** The details are confirmed and the account can be created. Also called when resuming there. */
  onConfirmed: () => void;
  onReply?: (message: ChatMessage) => void;
};

const greeting = (language: "he" | "en") =>
  createMessage("assistant", getRegistrationGreeting(language));

function readStored(): StoredChat | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as StoredChat) : undefined;
    return stored?.state?.status === "completed" ? undefined : stored;
  } catch {
    return undefined;
  }
}

function writeStored(chat: StoredChat | undefined): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    if (chat) localStorage.setItem(STORAGE_KEY, JSON.stringify(chat));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private browsing can refuse storage; the chat still works until the page closes.
  }
}

/** Turns a failed call into a code, so callers handle one kind of failure. */
async function attempt<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work();
  } catch {
    return { ok: false, code: "network", message: "" };
  }
}

export function useConversation({ language, services, onConfirmed, onReply }: Options) {
  const [state, setState] = useState(() => createInitialState(generateId(), language));
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ text: string; focusPath?: string | undefined }>();

  const inFlight = useRef(false);
  /** Raised by "start over", so a reply to the old chat is ignored. */
  const generation = useRef(0);
  const latest = useRef({ language, services, onConfirmed, onReply, state, messages });
  useEffect(() => {
    latest.current = { language, services, onConfirmed, onReply, state, messages };
  });

  const remember = useCallback(
    (next: ConversationState, transcript: ChatMessage[], saved: boolean | undefined) =>
      writeStored(
        saved
          ? { sessionId: next.sessionId }
          : {
              sessionId: next.sessionId,
              state: next,
              messages: transcript.slice(-MAX_LOCAL_MESSAGES),
            },
      ),
    [],
  );

  const show = useCallback((nextState: ConversationState, transcript: ChatMessage[]) => {
    setState(nextState);
    setMessages(transcript);
    if (nextState.currentStage === "completed") latest.current.onConfirmed();
  }, []);

  const restore = useCallback(async () => {
    const started = generation.current;
    const stored = readStored();
    if (stored?.state?.sessionId) {
      show({ ...stored.state, language }, stored.messages ?? [greeting(language)]);
      return;
    }
    // Without a reference the greeting shows at once, and a saved chat replaces it if one exists.
    if (stored?.sessionId) setIsRestoring(true);
    else setMessages([greeting(language)]);
    setRestoreFailed(false);
    const result = await attempt(() => latest.current.services.resume());
    setIsRestoring(false);
    // The visitor's language can be applied while the saved chat is still loading.
    const current = latest.current.language;
    if (started !== generation.current || inFlight.current) return;
    if (!result.ok) {
      if (stored?.sessionId) setRestoreFailed(true);
      return;
    }
    const isSame = !stored?.sessionId || result.data?.state.sessionId === stored.sessionId;
    if (result.data && isSame) {
      show({ ...result.data.state, language: current }, result.data.messages);
      remember(result.data.state, [], true);
    } else setMessages([greeting(current)]);
  }, [language, remember, show]);

  const hasStarted = useRef(false);
  useEffect(() => {
    if (hasStarted.current) return;
    hasStarted.current = true;
    void restore();
  }, [restore]);

  useEffect(() => {
    setState((current) => (current.language === language ? current : { ...current, language }));
    setMessages((current) =>
      current.length === 1 && current[0]!.role === "assistant" ? [greeting(language)] : current,
    );
  }, [language]);

  /** `focusPath` says which open question the text answers. */
  const send = useCallback(
    async (text: string, focusPath?: string) => {
      const content = redactSensitive(text).trim();
      if (!content || inFlight.current) return;
      inFlight.current = true;
      const started = generation.current;
      const { state: before, messages: transcript } = latest.current;
      const userMessage = createMessage("user", content);
      setMessages([...transcript, userMessage]);
      setDraft("");
      setError(null);
      setFailed(undefined);
      setIsLoading(true);
      const asked = focusPath ? { ...before, pendingQuestions: [focusPath] } : before;
      const result = await attempt(() => latest.current.services.send(content, asked));
      if (started !== generation.current) return;
      inFlight.current = false;
      setIsLoading(false);
      if (!result.ok) {
        // Nothing was saved, so the text goes back to the person instead of staying in the chat.
        setMessages(transcript);
        setDraft((current) => (current ? `${content}\n${current}` : content));
        setFailed({ text: content, focusPath });
        setError(result.code);
        return;
      }
      const { state: next, messages: replies, saved, nextStage } = result.data;
      const updated = [...transcript, userMessage, ...replies];
      setState(next);
      setMessages(updated);
      remember(next, updated, saved);
      for (const message of replies) latest.current.onReply?.(message);
      if (nextStage === "completed") latest.current.onConfirmed();
    },
    [remember],
  );

  const retry = useCallback(() => {
    // The person may have changed the returned text in the meantime.
    if (failed) void send(draft || failed.text, failed.focusPath);
  }, [draft, failed, send]);

  /** Resolves to an error code, or undefined when the value was saved. */
  const edit = useCallback(
    async (path: string, value: string): Promise<string | undefined> => {
      if (inFlight.current) return "busy";
      inFlight.current = true;
      const started = generation.current;
      const result = await attempt(() =>
        latest.current.services.edit(path, value, latest.current.state),
      );
      if (started !== generation.current) return undefined;
      inFlight.current = false;
      if (!result.ok) return result.code;
      setState(result.data.state);
      remember(result.data.state, latest.current.messages, result.data.saved);
      return undefined;
    },
    [remember],
  );

  const reset = useCallback(() => {
    generation.current++;
    inFlight.current = false;
    void attempt(async () => {
      await latest.current.services.discard(latest.current.state.sessionId);
      return { ok: true, data: undefined };
    });
    const fresh = createInitialState(generateId(), language);
    const transcript = [greeting(language)];
    setState(fresh);
    setMessages(transcript);
    setDraft("");
    setError(null);
    setFailed(undefined);
    setIsLoading(false);
    setIsRestoring(false);
    setRestoreFailed(false);
    // Remembered so that a reload does not bring the old chat back.
    remember(fresh, transcript, false);
  }, [language, remember]);

  /** Leaves nothing about the person in this browser once the account exists. */
  const clear = useCallback(() => {
    generation.current++;
    writeStored(undefined);
  }, []);

  const lastMessage = messages.at(-1);
  const quickReplies: QuickReply[] =
    lastMessage?.role === "assistant" ? (lastMessage.quickReplies ?? []) : [];

  return {
    state,
    messages,
    quickReplies,
    draft,
    setDraft,
    isLoading,
    isRestoring,
    restoreFailed,
    restore,
    error,
    send,
    retry,
    edit,
    reset,
    clear,
  };
}
