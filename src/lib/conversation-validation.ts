import { z } from "zod";
import {
  STAGE_ORDER,
  extractedProfileSchema,
  extractedSpouseSchema,
  extractedChildSchema,
  rotaryPositionSchema,
} from "./conversation";
import { conversationMemorySchema } from "./conversation-memory";
import { contactInfoSchema } from "./user-registration";
import { ageFromBirthDate, MIN_CHILD_AGE } from "./registration-interview";

// Zod schema for conversation state validation
export const conversationStateSchema = z.object({
  sessionId: z.string(),
  language: z.enum(["he", "en"]),
  currentStage: z.enum(STAGE_ORDER),
  completedStages: z.array(z.enum(STAGE_ORDER)),
  pendingQuestions: z.array(z.string()).default([]),
  memory: conversationMemorySchema.optional(),
  profile: extractedProfileSchema,
  contactInfo: contactInfoSchema.default({}),
  spouse: extractedSpouseSchema.optional(),
  children: z.array(extractedChildSchema).transform((children) =>
    children.filter((child) => {
      const age = child.dateOfBirth ? ageFromBirthDate(child.dateOfBirth) : child.age;
      return age !== undefined && age >= MIN_CHILD_AGE;
    }),
  ),
  networkingPreferences: z.record(z.string(), z.unknown()).default({}),
  clubId: z.string().optional(),
  customClub: z.string().optional(),
  previousClub: z.string().optional(),
  rotaryPositions: z.array(rotaryPositionSchema).optional(),
  joinYear: z.string().optional(),
  rotaryJoinDate: z.string().optional(),
  hasSpouse: z.boolean().optional(),
  hasChildren: z.boolean().optional(),
  hasEligibleChildren: z.boolean().optional(),
  skippedFields: z.array(z.string()).default([]),
  consent: z.record(z.string(), z.boolean()).default({}),
  emailVerification: z
    .object({
      status: z.enum(["pending", "sent", "verified", "failed"]),
      sessionKey: z.string().optional(),
      email: z.string().optional(),
      attempts: z.number().optional(),
      lastSentAt: z.number().optional(),
      verifiedAt: z.number().optional(),
    })
    .optional(),
  draftId: z.string().optional(),
  registrationMethod: z.enum(["form", "chat"]).optional(),
  status: z.enum(["in_progress", "review", "completed", "abandoned"]),
  createdAt: z.number(),
  updatedAt: z.number(),
  lastMessageAt: z.number().default(() => Date.now()),
});

export const chatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  timestamp: z.number(),
  quickReplies: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        value: z.string(),
      }),
    )
    .optional(),
});

export const processMessageInputSchema = z.object({
  message: z.string().min(1).max(5000),
  state: conversationStateSchema,
  conversationHistory: z.array(chatMessageSchema).optional(),
});
