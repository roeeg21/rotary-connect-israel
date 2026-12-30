/** Server functions behind the registration pages. Ownership always comes from the HttpOnly cookie. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CODE_LENGTH } from "./auth-shared";
import {
  finishRegistration,
  getFinishStatus,
  recordVerifiedEmail,
  startProfileEdit,
} from "./accounts.server";
import { sendCode, verifyCode } from "./otp.server";
import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";
import { draftIdSchema, privacyChoicesSchema, stepSchema } from "./registration-input";
import { requireRegistrationOwner, rotateRegistrationOwner } from "./registration-owner.server";
import * as drafts from "./registration-service.server";
import { safely } from "./safely.server";
import { requireSession } from "./session.server";

const methodSchema = z.enum(["form", "chat"]);

async function limitedOwner(): Promise<string> {
  const owner = requireRegistrationOwner();
  await enforceIpLimit(LIMITS.draftPerIp);
  await enforceLimit(LIMITS.draftPerOwner, owner);
  return owner;
}

export const createDraft = createServerFn({ method: "POST" })
  .validator(z.object({ method: methodSchema, initialData: z.unknown().optional() }))
  .handler(({ data }) =>
    safely("create-draft", async () =>
      drafts.createDraft(await limitedOwner(), data.method, data.initialData),
    ),
  );

/** The draft of this browser: a specific one, or the latest. There is no lookup by email. */
export const getMyDraft = createServerFn({ method: "POST" })
  .validator(z.object({ id: draftIdSchema.optional() }))
  .handler(({ data }) =>
    safely("get-draft", async () => {
      const owner = await limitedOwner();
      return data.id ? drafts.getDraft(owner, data.id) : drafts.getLatestDraft(owner);
    }),
  );

export const updateDraft = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: draftIdSchema,
      version: z.number().int().positive(),
      updates: z.object({
        data: z.unknown().optional(),
        currentStep: stepSchema.optional(),
        completedSteps: z.array(stepSchema).max(20).optional(),
        registrationMethod: methodSchema.optional(),
      }),
    }),
  )
  .handler(({ data }) =>
    safely("update-draft", async () =>
      drafts.updateDraft(await limitedOwner(), data.id, data.version, data.updates),
    ),
  );

export const startEditingProfile = createServerFn({ method: "POST" }).handler(() =>
  safely("edit-profile", async () =>
    startProfileEdit(await limitedOwner(), await requireSession()),
  ),
);

export const getRegistrationStatus = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().max(254) }))
  .handler(({ data }) =>
    safely("registration-status", async () => getFinishStatus(await limitedOwner(), data.email)),
  );

export const sendRegistrationCode = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().max(254) }))
  .handler(({ data }) =>
    safely("registration-code", () =>
      sendCode(data.email, "registration", requireRegistrationOwner()),
    ),
  );

export const verifyRegistrationCode = createServerFn({ method: "POST" })
  .validator(
    z.object({
      sessionKey: z.string().max(100),
      code: z.string().regex(new RegExp(`^\\d{${CODE_LENGTH}}$`)),
    }),
  )
  .handler(({ data }) =>
    safely("verify-registration-code", async () => {
      const owner = requireRegistrationOwner();
      const email = await verifyCode(data.sessionKey, data.code, "registration", owner);
      await recordVerifiedEmail(owner, email);
      return { email };
    }),
  );

export const completeRegistration = createServerFn({ method: "POST" })
  .validator(
    z.object({
      source: z.discriminatedUnion("type", [
        z.object({ type: z.literal("form"), draftId: draftIdSchema }),
        z.object({ type: z.literal("chat"), sessionId: draftIdSchema }),
      ]),
      password: z.string().max(200).optional(),
      privacy: privacyChoicesSchema,
      consent: z.object({
        dataAccuracy: z.boolean(),
        privacyNotice: z.boolean(),
        familyDataProcessing: z.boolean(),
        marketingCommunications: z.boolean().optional(),
      }),
    }),
  )
  .handler(({ data }) =>
    safely("complete-registration", async () => {
      await enforceIpLimit(LIMITS.completePerIp);
      const account = await finishRegistration(requireRegistrationOwner(), data);
      rotateRegistrationOwner();
      return account;
    }),
  );
