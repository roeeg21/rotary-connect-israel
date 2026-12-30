import { createFileRoute } from "@tanstack/react-router";

import { envNumber } from "@/lib/app-env.server";
import { assertSameOrigin, errorResponse, PublicError, readBody } from "@/lib/http.server";
import { enforceIpLimit, enforceLimit, LIMITS } from "@/lib/rate-limit.server";
import { requireRegistrationOwner } from "@/lib/registration-owner.server";
import {
  configuredProviders,
  transcribeRecording,
  voiceUnavailable,
  type SpokenLanguage,
} from "@/lib/transcription.server";
import { formatFromContentType, formatFromSignature } from "@/lib/voice/audio-format";

const LANGUAGES: readonly string[] = ["he", "en", "auto"] satisfies SpokenLanguage[];
const isLanguage = (value: string): value is SpokenLanguage => LANGUAGES.includes(value);

const unsupportedAudio = () =>
  new PublicError("unsupported_audio", "This kind of recording is not supported.", 415);

export const Route = createFileRoute("/api/voice/transcribe")({
  server: {
    handlers: {
      POST: ({ request }) => handleTranscribe(request),
    },
  },
});

/** The recording is held in memory for this request only. Never store or log it, or its text. */
export async function handleTranscribe(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    await enforceIpLimit(LIMITS.voicePerIp);
    await enforceLimit(LIMITS.voicePerOwner, requireRegistrationOwner());

    const language = new URL(request.url).searchParams.get("language") ?? "auto";
    if (!isLanguage(language)) {
      throw new PublicError("invalid_language", "The language must be he, en or auto.");
    }
    const format = formatFromContentType(request.headers.get("content-type"));
    if (!format) throw unsupportedAudio();
    const providers = configuredProviders();
    if (!providers.length) throw voiceUnavailable();

    // Vercel refuses request bodies above 4.5 MB before they get here.
    const bytes = await readBody(request, envNumber("VOICE_MAX_BYTES", 4_000_000, 1));
    if (!bytes.length) throw new PublicError("empty_audio", "The recording is empty.");
    if (formatFromSignature(bytes) !== format) throw unsupportedAudio();

    const text = await transcribeRecording({ bytes, format }, language, providers);
    return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "voice");
  }
}
