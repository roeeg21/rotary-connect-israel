import { createFileRoute } from "@tanstack/react-router";

import { members } from "@/data/members";
import { parseCount } from "@/lib/member-api";

export const Route = createFileRoute("/api/members/new")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const limit = parseCount(new URL(request.url).searchParams.get("limit"), 5, 1, 50);
        return Response.json(members.filter((m) => m.isNew).slice(0, limit));
      },
    },
  },
});
