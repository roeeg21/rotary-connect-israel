import { createFileRoute } from "@tanstack/react-router";
import { handleCurrentPhoto, handlePhotoRemoval } from "@/lib/photo-api.server";

export const Route = createFileRoute("/api/photos/mine")({
  server: {
    handlers: {
      GET: ({ request }) => handleCurrentPhoto(request),
      DELETE: ({ request }) => handlePhotoRemoval(request),
    },
  },
});
