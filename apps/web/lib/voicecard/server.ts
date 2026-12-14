import { DEFAULT_TRANSLATE_MODEL } from "@/lib/translate/limits";
import { createOpenAITranslator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { createCardHandlers } from "@/lib/voicecard/handlers";
import { CREATE_LIMIT_PER_ADDRESS, CREATE_WINDOW_MS } from "@/lib/voicecard/limits";
import { createCardStore } from "@/lib/voicecard/store";
import { createSupabase } from "@/lib/voicecard/supabase";
import { newOwnerToken } from "@/lib/voicecard/token";

// Builds the card handlers this server uses, from its environment:
//
//   SUPABASE_URL                  the project URL, server only.
//   SUPABASE_SECRET_KEY           the secret key, server only. Without
//                                 these two the card routes answer 503,
//                                 and only the example cards work.
//   OPENAI_API_KEY                optional: English lines at publishing.
//   RAWI_TRANSLATE_MODEL          optional model name.
//   OPENAI_BASE_URL               optional, used by tests.
//   NEXT_PUBLIC_SAMPLES_BASE_URL  where the example cards' audio is.

let handlers: ReturnType<typeof createCardHandlers> | null = null;

export function cardHandlers(): ReturnType<typeof createCardHandlers> {
  if (handlers !== null) return handlers;
  const url = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = process.env.RAWI_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL;
  handlers = createCardHandlers({
    store: url && secretKey ? createCardStore(createSupabase({ url, secretKey })) : null,
    translator: apiKey
      ? createOpenAITranslator({
          apiKey,
          model,
          baseUrl: process.env.OPENAI_BASE_URL?.trim() || undefined,
        })
      : null,
    createLimiter: new FixedWindowLimiter(CREATE_LIMIT_PER_ADDRESS, CREATE_WINDOW_MS),
    samplesBaseUrl: process.env.NEXT_PUBLIC_SAMPLES_BASE_URL?.trim() || null,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    newToken: newOwnerToken,
    log: (message) => console.error(message),
  });
  return handlers;
}
