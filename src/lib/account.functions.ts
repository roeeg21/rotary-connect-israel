/** Server functions for the signed-in person. Identity comes only from the session cookie. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  changePassword as changeAccountPassword,
  deleteAccount,
  getSignedInUser,
  toAccountView,
  updatePrivacy,
} from "./accounts.server";
import { enforceLimit, LIMITS } from "./rate-limit.server";
import { privacyChoicesSchema } from "./registration-input";
import { safely } from "./safely.server";
import { endSession, requireSession } from "./session.server";

async function limitedSession() {
  const session = await requireSession();
  await enforceLimit(LIMITS.accountPerUser, session.userId.toHexString());
  return session;
}

export const getMyAccount = createServerFn({ method: "GET" }).handler(() =>
  safely("get-account", async () => {
    const user = await getSignedInUser();
    return user && toAccountView(user);
  }),
);

export const signOutOfAccount = createServerFn({ method: "POST" }).handler(() =>
  safely("sign-out", async () => {
    await endSession();
    return true;
  }),
);

export const changePassword = createServerFn({ method: "POST" })
  .validator(
    z.object({ newPassword: z.string().max(200), currentPassword: z.string().max(200).optional() }),
  )
  .handler(({ data }) =>
    safely("change-password", async () => {
      await changeAccountPassword(await limitedSession(), data.newPassword, data.currentPassword);
      return true;
    }),
  );

export const updateMyPrivacy = createServerFn({ method: "POST" })
  .validator(privacyChoicesSchema)
  .handler(({ data }) =>
    safely("update-privacy", async () => updatePrivacy(await limitedSession(), data)),
  );

export const deleteMyAccount = createServerFn({ method: "POST" })
  .validator(z.object({ currentPassword: z.string().max(200).optional() }))
  .handler(({ data }) =>
    safely("delete-account", async () => {
      await deleteAccount(await limitedSession(), data.currentPassword);
      await endSession();
      return true;
    }),
  );
