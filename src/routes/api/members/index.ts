import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { members } from "@/data/members";
import { apiError, parseCount, profileById } from "@/lib/member-api";

const idsSchema = z.object({ ids: z.array(z.string()).max(200) });

export const Route = createFileRoute("/api/members/")({
  server: {
    handlers: {
      // All members, paginated
      GET: ({ request }) => {
        const params = new URL(request.url).searchParams;
        const limit = parseCount(params.get("limit"), 50, 1, 100);
        const offset = parseCount(params.get("offset"), 0, 0, members.length);
        return Response.json({
          members: members.slice(offset, offset + limit),
          total: members.length,
        });
      },
      // Specific people by id, in the order requested
      POST: async ({ request }) => {
        const parsed = idsSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return apiError("An ids array of up to 200 ids is required", 400);
        return Response.json(parsed.data.ids.map(profileById).filter(Boolean));
      },
    },
  },
});
