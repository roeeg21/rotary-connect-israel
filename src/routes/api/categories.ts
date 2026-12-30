import { createFileRoute } from "@tanstack/react-router";

import { handleCategories } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/categories")({
  server: {
    handlers: {
      GET: () => handleCategories(),
    },
  },
});
