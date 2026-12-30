import { createFileRoute } from "@tanstack/react-router";

import { handleMemberList, handleMembersByIds } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/members/")({
  server: {
    handlers: {
      GET: ({ request }) => handleMemberList(request),
      POST: ({ request }) => handleMembersByIds(request),
    },
  },
});
