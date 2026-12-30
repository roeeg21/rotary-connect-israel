/**
 * OpenAI-compatible AI Client Service
 * Works with OpenAI, Azure OpenAI, OpenRouter, and other compatible endpoints
 * Server-side only - API key must never be exposed to client
 */

import OpenAI from "openai";
import { z } from "zod/v4";
import {
  InvalidAiReplyError,
  maxRetries,
  requestTimeoutMs,
  type AiTokenUsage,
  type JsonCompletion,
  type JsonRequest,
} from "./ai-client.server";
import { CONVERSATION_QUALITY_RULES, withConversationQualityRules } from "./conversation-quality";

// Environment configuration
const OPENAI_API_KEY = process.env["OPENAI_API_KEY"];
const OPENAI_BASE_URL = process.env["OPENAI_BASE_URL"] || "https://api.openai.com/v1";
const OPENAI_MODEL = process.env["OPENAI_MODEL"] || "gpt-4o-mini";

/** Used only when the normal model returns something unusable. */
export const OPENAI_FALLBACK_MODEL = process.env["OPENAI_FALLBACK_MODEL"]?.trim() || undefined;

// Singleton client instance
let clientInstance: OpenAI | null = null;

/**
 * Get or create the OpenAI client instance
 */
function getClient(): OpenAI {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY environment variable is not set");
  }

  if (!clientInstance) {
    clientInstance = new OpenAI({
      apiKey: OPENAI_API_KEY,
      baseURL: OPENAI_BASE_URL,
      timeout: requestTimeoutMs(),
      maxRetries: maxRetries(),
    });
  }

  return clientInstance;
}

/**
 * Check if OpenAI-compatible API is configured and available
 */
export function isOpenAIConfigured(): boolean {
  return !!OPENAI_API_KEY;
}

/**
 * Message types for conversation
 */
export interface ConversationMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

/**
 * Options for OpenAI API calls
 */
export interface OpenAIOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
  onUsage?: (usage: AiTokenUsage) => void;
}

/** Newer models reject max_tokens and any temperature but their own. */
function limits(model: string, maxTokens: number, temperature: number) {
  return /^(?:openai\/)?(?:gpt-(?:[5-9]|\d\d)|o\d)/.test(model)
    ? { max_completion_tokens: maxTokens }
    : { max_tokens: maxTokens, temperature };
}

function usageOf(response: OpenAI.Chat.ChatCompletion, model: string): AiTokenUsage {
  return {
    provider: "openai",
    model,
    inputTokens: response.usage?.prompt_tokens ?? 0,
    outputTokens: response.usage?.completion_tokens ?? 0,
  };
}

/** The compact request used by registration turns. The caller validates the returned text. */
export async function completeJson(request: JsonRequest): Promise<JsonCompletion> {
  const response = await getClient().chat.completions.create({
    model: request.model,
    messages: [
      { role: "system", content: request.system },
      { role: "user", content: request.input },
    ],
    ...limits(request.model, request.maxTokens, 0),
    response_format: { type: "json_object" },
  });
  return {
    text: response.choices[0]?.message?.content ?? "",
    usage: usageOf(response, request.model),
  };
}

/**
 * Send a message to OpenAI and get a text response
 */
export async function sendMessage(
  messages: ConversationMessage[],
  options: OpenAIOptions = {},
): Promise<string> {
  const client = getClient();
  const model = options.model || OPENAI_MODEL;

  // Build messages array
  const apiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

  // Add system prompt if provided
  if (options.systemPrompt) {
    apiMessages.push({ role: "system", content: options.systemPrompt });
  }

  // Add conversation messages
  for (const msg of messages) {
    if (msg.role === "system") {
      apiMessages.push({ role: "system", content: msg.content });
    } else if (msg.role === "user") {
      apiMessages.push({ role: "user", content: msg.content });
    } else {
      apiMessages.push({ role: "assistant", content: msg.content });
    }
  }

  const response = await client.chat.completions.create({
    model,
    messages: apiMessages,
    ...limits(model, options.maxTokens || 2048, options.temperature ?? 0.7),
  });
  options.onUsage?.(usageOf(response, model));

  return response.choices[0]?.message?.content || "";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyZodSchema = z.ZodType<any, any, any>;

/**
 * Send a message and parse the response as JSON using a Zod schema
 */
export async function sendMessageWithSchema<T extends AnyZodSchema>(
  messages: ConversationMessage[],
  schema: T,
  options: OpenAIOptions = {},
): Promise<z.infer<T>> {
  const client = getClient();
  const model = options.model || OPENAI_MODEL;
  const jsonSchema = zodToJsonSchema(schema);

  // Add JSON instruction to system prompt
  const jsonInstruction = `
IMPORTANT: You must respond with valid JSON only. No markdown, no code blocks, no explanations.
The response must be a valid JSON object that matches this exact schema:
${JSON.stringify(jsonSchema, null, 2)}

CRITICAL RULES:
1. Return ONLY valid JSON, no other text
2. All required fields must be present
3. Follow the exact types specified in the schema
`;

  const combinedPrompt = options.systemPrompt
    ? `${options.systemPrompt}\n\n${jsonInstruction}`
    : jsonInstruction;
  const systemPrompt = options.systemPrompt?.includes(CONVERSATION_QUALITY_RULES)
    ? withConversationQualityRules(combinedPrompt)
    : combinedPrompt;

  // Build messages array
  const apiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
  ];

  // Add conversation messages
  for (const msg of messages) {
    if (msg.role === "user") {
      apiMessages.push({ role: "user", content: msg.content });
    } else if (msg.role === "assistant") {
      apiMessages.push({ role: "assistant", content: msg.content });
    }
  }

  const response = await client.chat.completions.create({
    model,
    messages: apiMessages,
    ...limits(model, options.maxTokens || 2048, options.temperature ?? 0.3),
    response_format: { type: "json_object" },
  });
  options.onUsage?.(usageOf(response, model));

  let parsed: unknown;
  try {
    parsed = JSON.parse(response.choices[0]?.message?.content || "{}");
  } catch {
    throw new InvalidAiReplyError("OpenAI returned invalid JSON");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new InvalidAiReplyError("OpenAI returned an unexpected shape");
  return result.data;
}

/**
 * Convert Zod schema to JSON schema for prompting
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function zodToJsonSchema(schema: any): Record<string, unknown> {
  const def = schema._def || schema._zod?.def;

  if (!def) {
    return { type: "string" };
  }

  const typeName = def.typeName || def.type;

  if (typeName === "ZodObject" || typeName === "object") {
    const shape = typeof def.shape === "function" ? def.shape() : def.shape;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    if (shape) {
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(value);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const valueDef = (value as any)._def || (value as any)._zod?.def;
        if (
          valueDef &&
          !["ZodOptional", "ZodDefault", "optional", "default"].includes(
            valueDef.typeName ?? valueDef.type,
          )
        ) {
          required.push(key);
        }
      }
    }

    return { type: "object", properties, required };
  }

  if (typeName === "ZodArray" || typeName === "array") {
    return { type: "array", items: zodToJsonSchema(def.element ?? def.type) };
  }

  if (typeName === "ZodString" || typeName === "string") {
    return { type: "string" };
  }

  if (typeName === "ZodNumber" || typeName === "number") {
    return { type: "number" };
  }

  if (typeName === "ZodBoolean" || typeName === "boolean") {
    return { type: "boolean" };
  }

  if (typeName === "ZodEnum" || typeName === "enum") {
    return { type: "string", enum: def.values ?? Object.values(def.entries ?? {}) };
  }

  if (typeName === "ZodOptional" || typeName === "optional") {
    return zodToJsonSchema(def.innerType || def.wrapped);
  }

  if (typeName === "ZodDefault" || typeName === "default") {
    return zodToJsonSchema(def.innerType || def.wrapped);
  }

  if (typeName === "ZodNullable" || typeName === "nullable") {
    return { ...zodToJsonSchema(def.innerType || def.wrapped), nullable: true };
  }

  return { type: "string" };
}

/**
 * Send a search query interpretation request
 * Uses a faster response configuration for quick results
 */
export async function interpretSearchQuery<T extends AnyZodSchema>(
  query: string,
  schema: T,
  systemPrompt: string,
  onUsage?: (usage: AiTokenUsage) => void,
): Promise<z.infer<T>> {
  return sendMessageWithSchema([{ role: "user", content: query }], schema, {
    ...(onUsage && { onUsage }),
    systemPrompt,
    maxTokens: 1024,
    temperature: 0.2,
  });
}

/**
 * Send a registration conversation message
 * Uses higher temperature for natural conversation
 */
export async function sendRegistrationMessage(
  conversationHistory: ConversationMessage[],
  systemPrompt: string,
): Promise<string> {
  return sendMessage(conversationHistory, {
    systemPrompt,
    maxTokens: 1024,
    temperature: 0.7,
  });
}

/**
 * Extract structured data from a registration conversation
 */
export async function extractRegistrationData<T extends AnyZodSchema>(
  conversationHistory: ConversationMessage[],
  schema: T,
  systemPrompt: string,
): Promise<z.infer<T>> {
  return sendMessageWithSchema(conversationHistory, schema, {
    systemPrompt,
    maxTokens: 2048,
    temperature: 0.2,
  });
}

export { OPENAI_MODEL };
