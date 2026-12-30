import { z } from "zod";
import {
  CONFIRMATION_REASONS,
  STAGE_ORDER,
  VALUE_PROBLEMS,
  extractedProfileSchema,
  extractedSpouseSchema,
  extractedChildSchema,
  rotaryPositionSchema,
} from "./conversation";
import { conversationMemorySchema } from "./conversation-memory";
import { contactInfoSchema } from "./user-registration";
import { ageFromBirthDate, MIN_CHILD_AGE } from "./registration-interview";

const id = z.string().min(1).max(100);
const path = z.string().max(200);
const shortText = z.string().max(300);
const paths = z.array(path).max(500);
const updateSchema = z.object({ path, value: z.string().max(5000) });

/** Bounds every nested value, because the profile schemas check only types. */
function withinLimits(value: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (typeof value === "string") return value.length <= 5000;
  if (Array.isArray(value)) {
    return value.length <= 50 && value.every((item) => withinLimits(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const items = Object.values(value);
    return items.length <= 100 && items.every((item) => withinLimits(item, depth + 1));
  }
  return true;
}
const bounded = <T extends z.ZodType>(schema: T) =>
  schema.refine((value) => withinLimits(value), "Too much data");

/** The shape of a chat from the page or the mobile app. chat-turn.server.ts decides what to trust. */
export const conversationStateSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  language: z.enum(["he", "en"]),
  currentStage: z.enum(STAGE_ORDER),
  completedStages: z.array(z.enum(STAGE_ORDER)).max(50),
  pendingQuestions: paths.default([]),
  memory: conversationMemorySchema.optional(),
  profile: bounded(extractedProfileSchema),
  contactInfo: bounded(contactInfoSchema).default({}),
  spouse: bounded(extractedSpouseSchema).optional(),
  children: bounded(z.array(extractedChildSchema)).transform((children) =>
    children.filter((child) => {
      const age = child.dateOfBirth ? ageFromBirthDate(child.dateOfBirth) : child.age;
      return age !== undefined && age >= MIN_CHILD_AGE;
    }),
  ),
  networkingPreferences: bounded(z.record(z.string(), z.unknown())).default({}),
  clubId: shortText.optional(),
  customClub: shortText.optional(),
  previousClub: shortText.optional(),
  rotaryPositions: bounded(z.array(rotaryPositionSchema)).optional(),
  joinYear: shortText.optional(),
  rotaryJoinDate: shortText.optional(),
  hasSpouse: z.boolean().optional(),
  hasChildren: z.boolean().optional(),
  hasEligibleChildren: z.boolean().optional(),
  skippedFields: paths.default([]),
  consent: bounded(z.record(z.string(), z.boolean())).default({}),
  emailVerification: z
    .object({
      status: z.enum(["pending", "sent", "verified", "failed"]),
      sessionKey: shortText.optional(),
      email: shortText.optional(),
      attempts: z.number().optional(),
      lastSentAt: z.number().optional(),
      verifiedAt: z.number().optional(),
    })
    .optional(),
  version: z.number().int().min(0).optional(),
  validationErrors: z
    .array(z.object({ path, code: z.enum(VALUE_PROBLEMS) }))
    .max(100)
    .optional(),
  needsConfirmation: z
    .array(
      z.object({
        path,
        reason: z.enum(CONFIRMATION_REASONS),
        updates: z.array(updateSchema).max(60),
      }),
    )
    .max(100)
    .optional(),
  missingRequired: paths.optional(),
  missingOptional: paths.optional(),
  draftId: id.optional(),
  registrationMethod: z.enum(["form", "chat"]).optional(),
  status: z.enum(["in_progress", "review", "completed", "abandoned"]),
  createdAt: z.number(),
  updatedAt: z.number(),
  lastMessageAt: z.number().default(() => Date.now()),
});

export const chatMessageSchema = z.object({
  id,
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().max(20_000),
  timestamp: z.number(),
  quickReplies: z
    .array(
      z.object({
        id,
        label: shortText,
        value: shortText,
      }),
    )
    .max(10)
    .optional(),
});

export const processMessageInputSchema = z.object({
  message: z.string().min(1).max(5000),
  state: conversationStateSchema,
  // Only the mobile app sends this; the page relies on the transcript saved on the server.
  conversationHistory: z.array(chatMessageSchema).max(1000).optional(),
});

/** One value changed in the details panel, without AI. An empty value removes an optional detail. */
export const editDetailInputSchema = z.object({
  path,
  value: z.string().max(2000),
  state: conversationStateSchema,
});
export type ConversationStateInput = z.input<typeof conversationStateSchema>;
