/**
 * Runs one chat message or one direct edit against the saved registration. Shared by the web server
 * functions and the mobile endpoint.
 */
import { enforceIpLimit, LIMITS } from "./rate-limit.server";
import { processUserMessage } from "./ai-service.server";
import {
  getConversationSession,
  saveConversationSession,
  type ChatSessionDocument,
} from "./chat.server";
import {
  applyChatResponse,
  createInitialState,
  createMessage,
  type ChatMessage,
  type ChatResponse,
  type ConversationState,
} from "./conversation";
import { emptyConversationMemory, rememberFacts } from "./conversation-memory";
import { logError, PublicError } from "./http.server";
import { getCollection, isDatabaseConfigured } from "./mongo.server";
import { redactSensitive } from "./redaction";
import { applyChecked, checkUpdates } from "./registration-checks";
import {
  clearDetail,
  isEditableDetail,
  listDetails,
  missingRequired,
} from "./registration-details";
import { applyInterviewUpdates, skipInterviewQuestions } from "./registration-interview";
import { findRegistrationOwner } from "./registration-owner.server";

const MAX_SAVED_MESSAGES = 200;
const MAX_STATEMENTS = 50;
const EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export type ChatTurnResult = Omit<ChatResponse, "state"> & {
  state: ConversationState;
  /** False when the database is unavailable and only the browser holds the registration. */
  saved?: boolean;
};

const running = new Map<string, { message: string; result: Promise<ChatTurnResult> }>();

/** Messages of one chat run one after another here; a repeated click shares the first one's result. */
export async function processChatTurn(
  rawMessage: string,
  state: ConversationState,
  history: ChatMessage[] = [],
): Promise<ChatTurnResult> {
  const message = redactSensitive(rawMessage);
  const key = `${currentOwner()}:${state.sessionId}`;
  const current = running.get(key);
  if (current?.message === message) return current.result;
  const result = (current?.result ?? Promise.resolve(undefined))
    .catch(() => undefined)
    .then(() => runTurn(message, state, history));
  const entry = { message, result };
  running.set(key, entry);
  try {
    return await result;
  } finally {
    if (running.get(key) === entry) running.delete(key);
  }
}

/** Only ever joins requests from the same browser. Outside a request there is nothing to join. */
function currentOwner(): string {
  try {
    return findRegistrationOwner() ?? crypto.randomUUID();
  } catch {
    return "no-request";
  }
}

async function runTurn(
  message: string,
  clientState: ConversationState,
  history: ChatMessage[],
): Promise<ChatTurnResult> {
  const session = await loadSession(clientState);
  const { state } = session;
  let messages = session.found ? session.messages : adoptHistory(history);
  const latest = messages.at(-1);
  if (latest?.role !== "user" || latest.content !== message) {
    messages = [...messages, createMessage("user", message)];
  }
  const response = await processUserMessage(message, state, messages);
  const updated = applyChatResponse(state, response);
  const added = [...messages.slice(session.messages.length), ...response.messages];
  const { state: stored, saved } = await persist(session, updated, added);
  return { ...response, state: stored, saved };
}

/** Changes one value from the details panel, through the same rules as a chat message. No AI. */
export async function editRegistrationDetail(
  path: string,
  value: string,
  clientState: ConversationState,
): Promise<{ state: ConversationState; saved: boolean }> {
  const session = await loadSession(clientState);
  let { state } = session;
  if (!isEditableDetail(state, path)) {
    throw new PublicError("not_found", "This detail cannot be edited.", 404);
  }
  if (!value.trim()) {
    const next = clearDetail(state, path);
    if (missingRequired(next).length > missingRequired(state).length) {
      throw new PublicError("required", "This detail is required.");
    }
    state = next;
  } else {
    const update = { path, value: redactSensitive(value) };
    const { accepted, problems, conflicts } = checkUpdates(state, [update], {
      settled: [path],
      isCorrection: true,
    });
    if (problems[0]) throw new PublicError(problems[0].code, "This value is not valid.");
    if (conflicts[0]) throw new PublicError("conflicting_value", "This value does not fit.");
    const next = rememberFacts(applyChecked(state, accepted));
    const shown = (from: ConversationState) =>
      listDetails(from)
        .flatMap((group) => group.items)
        .find((item) => item.path === path)?.value;
    // The whitelist refuses a value silently, for example an option that does not exist.
    if (shown(next) === shown(state) && shown(state) !== value.trim()) {
      throw new PublicError("invalid_choice", "This value is not valid.");
    }
    state = next;
  }
  state = {
    ...state,
    pendingQuestions: state.pendingQuestions.filter((item) => item !== path),
    missingRequired: missingRequired(state).map((question) => question.key),
    // A changed detail has to be confirmed again.
    currentStage: state.currentStage === "completed" ? "review" : state.currentStage,
    updatedAt: Date.now(),
  };
  return persist(session, state, []);
}

// --- Loading: the server's copy wins, a browser's copy is only a set of answers --------------------

type LoadedSession = {
  found: boolean;
  /** The version that was read, or undefined when nothing was. */
  version: number | undefined;
  state: ConversationState;
  messages: ChatMessage[];
};

async function loadSession(clientState: ConversationState): Promise<LoadedSession> {
  let saved: ChatSessionDocument | null = null;
  try {
    saved = await getConversationSession(clientState.sessionId);
  } catch (error) {
    logError("load-chat", error);
  }
  if (!saved) {
    // Every new chat is stored for weeks, so one visitor may start only so many.
    if (isDatabaseConfigured()) await enforceIpLimit(LIMITS.newChatPerIp);
    const state = adoptClientState(clientState);
    return { found: false, version: undefined, state, messages: [] };
  }
  const state = { ...saved.state, language: clientState.language };
  // The page may point at one open question, for example from the list of missing details.
  const focus = clientState.pendingQuestions;
  if (focus.length === 1 && missingRequired(state).some((question) => question.key === focus[0])) {
    state.pendingQuestions = focus;
  }
  return { found: true, version: saved.state.version ?? 0, state, messages: saved.messages };
}

/** Rebuilds a state from the browser's answers. Verification, consent and completion never survive. */
export function adoptClientState(client: ConversationState): ConversationState {
  const fresh = createInitialState(client.sessionId, client.language);
  const { facts } = rememberFacts({ ...client, memory: emptyConversationMemory() }).memory!;
  const updates = Object.entries(facts).map(([path, value]) => ({ path, value }));
  const { accepted } = checkUpdates(fresh, updates, { isCorrection: true });
  const rebuilt = rememberFacts(applyInterviewUpdates(fresh, accepted));
  if (client.clubId) rebuilt.clubId = client.clubId;
  const state = skipInterviewQuestions(rebuilt, client.skippedFields ?? []);
  const isKnown = (path: string) => /^[A-Za-z0-9.]{1,80}$/.test(path);
  const claimsReview = client.currentStage === "review" || client.currentStage === "completed";
  const stage = !claimsReview
    ? client.currentStage
    : missingRequired(state).length
      ? "personal"
      : "review";
  return {
    ...state,
    currentStage: stage === "email_verification" ? "personal" : stage,
    pendingQuestions: client.pendingQuestions.filter(isKnown),
    // Contradictions waiting for an answer hold unsaved values, so they are checked again on use.
    needsConfirmation: client.needsConfirmation ?? [],
    memory: {
      ...state.memory!,
      statements: (client.memory?.statements ?? []).slice(-MAX_STATEMENTS),
      askedFields: (client.memory?.askedFields ?? []).filter(isKnown),
      deferredFields: (client.memory?.deferredFields ?? []).filter(isKnown),
    },
    status: stage === "review" ? "review" : "in_progress",
    createdAt: client.createdAt,
    version: client.version ?? 0,
  };
}

const MAX_ADOPTED_CHARACTERS = 60_000;

/** Keeps the newest messages a device sent for a chat the server has not seen, up to a total size. */
function adoptHistory(history: ChatMessage[]): ChatMessage[] {
  let characters = 0;
  return history
    .filter((item) => item.role !== "system")
    .slice(-MAX_SAVED_MESSAGES)
    .reverse()
    .filter((item) => (characters += item.content.length + 200) <= MAX_ADOPTED_CHARACTERS)
    .reverse()
    .map(({ quickReplies: _, ...item }) => ({ ...item, content: redactSensitive(item.content) }));
}

// --- Saving: never overwrite what another message saved in the meantime ----------------------------

async function persist(
  session: LoadedSession,
  updated: ConversationState,
  added: ChatMessage[],
): Promise<{ state: ConversationState; saved: boolean }> {
  let base = session;
  let next = updated;
  // Await the write: serverless runtimes can stop after the HTTP response is returned.
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = trimMemory({ ...next, version: (base.version ?? 0) + 1 });
    const messages = [...base.messages, ...added].slice(-MAX_SAVED_MESSAGES);
    try {
      if (await saveIfUnchanged(base, state, messages)) return { state, saved: true };
      const latest = await getConversationSession(updated.sessionId);
      if (!latest) return { state, saved: false };
      base = {
        found: true,
        version: latest.state.version ?? 0,
        state: latest.state,
        messages: latest.messages,
      };
      next = mergeTurn(latest.state, session.state, updated);
    } catch (error) {
      // The browser keeps its copy and sends it again with the next message.
      logError("save-chat", error);
      return { state, saved: false };
    }
  }
  throw new PublicError("conflict", "The registration changed at the same time. Try again.", 409);
}

/** False when somebody saved after this version was read. */
async function saveIfUnchanged(
  base: LoadedSession,
  state: ConversationState,
  messages: ChatMessage[],
): Promise<boolean> {
  const ownerHash = isDatabaseConfigured() ? findRegistrationOwner() : undefined;
  // A browser's very first request has no stored chat that could be overwritten.
  if (!ownerHash) {
    await saveConversationSession(state, messages);
    return true;
  }
  const chats = await getCollection<ChatSessionDocument>("chats");
  const { sessionId } = state;
  const now = new Date();
  const fields = {
    state,
    messages,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + EXPIRY_MS),
  };
  if (!base.found) {
    const result = await chats.updateOne(
      { ownerHash, sessionId },
      { $setOnInsert: { ...fields, createdAt: now } },
      { upsert: true },
    );
    return result.upsertedCount === 1;
  }
  const version = base.version || { $in: [0, null] };
  const result = await chats.updateOne(
    { ownerHash, sessionId, "state.version": version } as Parameters<typeof chats.updateOne>[0],
    { $set: fields },
  );
  return result.matchedCount === 1;
}

/** Replays what this turn changed on top of a newer copy. */
export function mergeTurn(
  latest: ConversationState,
  before: ConversationState,
  after: ConversationState,
): ConversationState {
  const factsOf = (state: ConversationState) =>
    rememberFacts({ ...state, memory: emptyConversationMemory() }).memory!.facts;
  const earlier = factsOf(before);
  const changes = Object.entries(factsOf(after))
    .filter(([path, value]) => earlier[path] !== value)
    .map(([path, value]) => ({ path, value }));
  const merged = rememberFacts(applyInterviewUpdates(latest, changes));
  const memory = after.memory ?? emptyConversationMemory();
  const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
  const missing = missingRequired(merged).map((question) => question.key);
  const isReady = after.status !== "review" || !missing.length;
  return {
    ...merged,
    skippedFields: union(latest.skippedFields, after.skippedFields),
    pendingQuestions: after.pendingQuestions,
    validationErrors: after.validationErrors ?? [],
    needsConfirmation: after.needsConfirmation ?? [],
    missingRequired: missing,
    missingOptional: after.missingOptional ?? [],
    memory: {
      ...merged.memory!,
      statements: [...merged.memory!.statements, ...memory.statements.slice(-1)],
      askedFields: union(merged.memory!.askedFields, memory.askedFields),
      deferredFields: union(merged.memory!.deferredFields, memory.deferredFields),
    },
    currentStage: isReady ? after.currentStage : "personal",
    completedStages: after.completedStages,
    status: isReady ? after.status : "in_progress",
    updatedAt: Date.now(),
    lastMessageAt: Date.now(),
  };
}

function trimMemory(state: ConversationState): ConversationState {
  if (!state.memory || state.memory.statements.length <= MAX_STATEMENTS) return state;
  const statements = state.memory.statements.slice(-MAX_STATEMENTS);
  return { ...state, memory: { ...state.memory, statements } };
}
