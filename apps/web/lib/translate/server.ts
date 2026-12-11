import { TranslationCache } from "@/lib/translate/cache";
import { createTranslateHandler } from "@/lib/translate/handler";
import {
  DEFAULT_TRANSLATE_MODEL,
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  MAX_CACHED_LINES,
  VISITOR_LIMIT,
  VISITOR_WINDOW_MS,
} from "@/lib/translate/limits";
import { createOpenAITranslator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import seed from "@/lib/translate/seed.json";

// Builds the one handler this server uses, from its environment:
//
//   OPENAI_API_KEY        the key, server only. Without it the route answers
//                         503 and the page shows captions without English.
//   RAWI_TRANSLATE_MODEL  optional model name.
//   OPENAI_BASE_URL       optional, used by tests to point at a stand-in.

let handler: ((request: Request) => Promise<Response>) | null = null;

export function translateHandler(): (request: Request) => Promise<Response> {
  if (handler !== null) return handler;
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = process.env.RAWI_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL;
  handler = createTranslateHandler({
    translator: apiKey
      ? createOpenAITranslator({
          apiKey,
          model,
          baseUrl: process.env.OPENAI_BASE_URL?.trim() || undefined,
        })
      : null,
    model,
    cache: new TranslationCache(MAX_CACHED_LINES, seed as Record<string, string>),
    visitorLimiter: new FixedWindowLimiter(VISITOR_LIMIT, VISITOR_WINDOW_MS),
    globalLimiter: new FixedWindowLimiter(GLOBAL_LIMIT, GLOBAL_WINDOW_MS),
    now: () => Date.now(),
    log: (message) => console.error(message),
  });
  return handler;
}
