import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { assertSameOrigin, errorResponse, PublicError, readJson } from "@/lib/http.server";
import { sendCode } from "@/lib/otp.server";

const schema = z.object({ email: z.string().max(254) });

export const Route = createFileRoute("/api/auth/send-otp")({
  server: {
    handlers: {
      // The answer is the same whether or not the address has an account.
      POST: async ({ request }) => {
        try {
          assertSameOrigin(request);
          const parsed = schema.safeParse(await readJson(request, 2_000));
          if (!parsed.success) throw new PublicError("invalid_email", "Email is required");
          const { sessionKey } = await sendCode(parsed.data.email, "sign-in");
          return Response.json({ success: true, sessionKey });
        } catch (error) {
          return errorResponse(error, "send-code");
        }
      },
    },
  },
});
