import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { recordVerifiedEmail, signInWithVerifiedEmail } from "@/lib/accounts.server";
import { CODE_LENGTH } from "@/lib/auth-shared";
import { assertSameOrigin, errorResponse, PublicError, readJson } from "@/lib/http.server";
import { verifyCode } from "@/lib/otp.server";
import { requireRegistrationOwner } from "@/lib/registration-owner.server";

const schema = z.object({
  sessionKey: z.string().min(1).max(100),
  code: z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{${CODE_LENGTH}}$`)),
});

export const Route = createFileRoute("/api/auth/verify-otp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          assertSameOrigin(request);
          const parsed = schema.safeParse(await readJson(request, 2_000));
          if (!parsed.success) {
            throw new PublicError("code_wrong", `Code must be ${CODE_LENGTH} digits`);
          }
          const { sessionKey, code } = parsed.data;
          const email = await verifyCode(sessionKey, code, "sign-in");
          const user = await signInWithVerifiedEmail(email);
          // No account yet: the proven address carries over to registration in this browser.
          if (!user) await recordVerifiedEmail(requireRegistrationOwner(), email);
          return Response.json({ success: true, email, user });
        } catch (error) {
          return errorResponse(error, "verify-code");
        }
      },
    },
  },
});
