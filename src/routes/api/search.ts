import { createFileRoute } from "@tanstack/react-router";

import { handleSearch } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      POST: ({ request }) => handleSearch(request),
    },
  },
});
