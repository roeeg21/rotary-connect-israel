import { createFileRoute } from "@tanstack/react-router";

import { handleNewMembers } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/members/new")({
  server: {
    handlers: {
      GET: ({ request }) => handleNewMembers(request),
    },
  },
});
