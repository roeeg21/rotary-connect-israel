import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { signInWithPassword } from "@/lib/accounts.server";
import { normalizeEmail } from "@/lib/auth-shared";
import { assertSameOrigin, errorResponse, PublicError, readJson } from "@/lib/http.server";
import {
  enforceIpLimit,
  enforceLimit,
  enforceSubjectAndIpLimit,
  LIMITS,
} from "@/lib/rate-limit.server";

const schema = z.object({ email: z.string().max(254), password: z.string().min(1).max(200) });

export const Route = createFileRoute("/api/auth/verify-password")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          assertSameOrigin(request);
          const parsed = schema.safeParse(await readJson(request, 2_000));
          const email = parsed.success && normalizeEmail(parsed.data.email);
          if (!parsed.success || !email) {
            throw new PublicError("wrong_credentials", "Incorrect email or password.", 401);
          }
          await enforceIpLimit(LIMITS.passwordPerIp);
          await enforceSubjectAndIpLimit(LIMITS.passwordPerEmailAndIp, email);
          await enforceLimit(LIMITS.passwordPerEmail, email);
          const user = await signInWithPassword(email, parsed.data.password);
          return Response.json({ success: true, email: user.email, user });
        } catch (error) {
          return errorResponse(error, "verify-password");
        }
      },
    },
  },
});
