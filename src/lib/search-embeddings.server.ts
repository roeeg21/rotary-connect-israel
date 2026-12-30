/**
 * Optional search by meaning, off unless SEARCH_EMBEDDINGS=on. Only the professional text built in
 * search-projection.server.ts is ever sent. Every failure leaves the ordinary search working.
 */
import { GoogleGenerativeAI, type EmbedContentRequest } from "@google/generative-ai";
import type { ObjectId } from "mongodb";
import OpenAI from "openai";
import { assertAiBudget, recordAiUsage } from "./ai-budget.server";
import { envNumber } from "./app-env.server";
import { logError } from "./http.server";
import { getCollection } from "./mongo.server";
import { invalidateSearchCorpus } from "./search-corpus.server";
import type { SearchIndexDocument } from "./search-index.server";

const DIMENSIONS = 768;
const RETRY_MS = 10 * 60 * 1000;

type Provider = { name: "openai" | "gemini"; model: string; minScore: number };

function provider(): Provider | undefined {
  const model = process.env["SEARCH_EMBEDDING_MODEL"];
  if (process.env["OPENAI_API_KEY"]) {
    const isOpenRouter = /openrouter/.test(process.env["OPENAI_BASE_URL"] ?? "");
    const fallback = `${isOpenRouter ? "openai/" : ""}text-embedding-3-small`;
    return { name: "openai", model: model || fallback, minScore: 0.3 };
  }
  if (process.env["GEMINI_API_KEY"]) {
    return { name: "gemini", model: model || "gemini-embedding-2", minScore: 0.6 };
  }
  return undefined;
}

export const areEmbeddingsEnabled = (): boolean =>
  process.env["SEARCH_EMBEDDINGS"]?.toLowerCase() === "on" && !!provider();

/** Vectors from different models cannot be compared, so each is stored with this name. */
export function embeddingModelId(): string | undefined {
  const current = provider();
  return current && `${current.name}:${current.model}:${DIMENSIONS}`;
}

async function embed(
  text: string,
  purpose: "query" | "document",
  timeout: number,
): Promise<number[]> {
  const current = provider();
  if (!current) throw new Error("No embedding provider");
  await assertAiBudget("embedding");
  const started = Date.now();
  let inputTokens = Math.ceil(text.length / 2);
  let values: number[] = [];
  try {
    if (current.name === "openai") {
      const client = new OpenAI({
        apiKey: process.env["OPENAI_API_KEY"],
        baseURL: process.env["OPENAI_BASE_URL"] || "https://api.openai.com/v1",
        timeout,
        maxRetries: 0,
      });
      const response = await client.embeddings.create({
        model: current.model,
        input: text,
        dimensions: DIMENSIONS,
        encoding_format: "float",
      });
      inputTokens = response.usage?.prompt_tokens ?? inputTokens;
      values = response.data[0]?.embedding ?? [];
    } else {
      const input =
        purpose === "query"
          ? `task: search result | query: ${text}`
          : `title: none | text: ${text}`;
      // The SDK passes outputDimensionality through but its types do not list it.
      const request: EmbedContentRequest & { outputDimensionality: number } = {
        content: { role: "user", parts: [{ text: input }] },
        outputDimensionality: DIMENSIONS,
      };
      const response = await new GoogleGenerativeAI(process.env["GEMINI_API_KEY"] ?? "")
        .getGenerativeModel({ model: current.model })
        .embedContent(request, { timeout });
      values = response.embedding.values;
    }
    if (!values.length || !values.every(Number.isFinite)) throw new Error("Invalid embedding");
    return values;
  } finally {
    await recordAiUsage({
      scope: "embedding",
      provider: current.name,
      model: current.model,
      inputTokens,
      outputTokens: 0,
      ms: Date.now() - started,
      ok: values.length > 0,
    });
  }
}

/** Embeds entries that are new or whose professional details changed. Returns how many it tried. */
export async function refreshEmbeddings(limit: number): Promise<number> {
  if (!areEmbeddingsEnabled()) return 0;
  const model = embeddingModelId() ?? "";
  let tried = 0;
  try {
    const index = await getCollection<SearchIndexDocument>("searchIndex");
    for (; tried < limit; tried++) {
      const now = new Date();
      // Reserving the entry keeps parallel servers from paying twice, and spaces out retries.
      const entry = await index.findOneAndUpdate(
        {
          embeddingModel: { $ne: model },
          text: { $ne: "" },
          $or: [{ embeddingRetryAt: { $exists: false } }, { embeddingRetryAt: { $lte: now } }],
        },
        { $set: { embeddingRetryAt: new Date(now.getTime() + RETRY_MS) } },
        { projection: { text: 1, contentHash: 1 } },
      );
      if (!entry) break;
      const embedding = await embed(entry.text, "document", 10_000);
      await index.updateOne(
        { _id: entry._id as ObjectId, contentHash: entry.contentHash },
        { $set: { embedding, embeddingModel: model }, $unset: { embeddingRetryAt: true } },
      );
      invalidateSearchCorpus();
    }
  } catch (error) {
    logError("search-embedding", error);
    return 0;
  }
  return tried;
}

const QUERY_TTL_MS = 10 * 60 * 1000;
const queries = new Map<string, { at: number; vector: Promise<number[]> }>();

function embedQuery(query: string): Promise<number[]> {
  const key = `${embeddingModelId()}\0${query.trim().toLowerCase()}`;
  const known = queries.get(key);
  if (known && Date.now() - known.at < QUERY_TTL_MS) return known.vector;
  const vector = embed(query, "query", 2_500);
  queries.set(key, { at: Date.now(), vector });
  vector.catch(() => queries.delete(key));
  if (queries.size > 200) queries.delete(queries.keys().next().value ?? "");
  return vector;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

/** Ids of the people closest in meaning, best first; empty when the feature is off or fails. */
export async function findSimilar(
  query: string,
  embeddings: Map<string, number[]>,
  limit = 20,
): Promise<{ id: string; score: number }[]> {
  if (!areEmbeddingsEnabled() || !embeddings.size) return [];
  try {
    const vector = await embedQuery(query);
    const minScore = envNumber("SEARCH_EMBEDDING_MIN_SCORE", provider()?.minScore ?? 0.5, 0, 1);
    return [...embeddings]
      .map(([id, embedding]) => ({ id, score: cosineSimilarity(vector, embedding) }))
      .filter(({ score }) => score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  } catch (error) {
    logError("search-query-embedding", error);
    return [];
  }
}
