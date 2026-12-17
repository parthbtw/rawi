import { usdToMicroUsd } from "@/lib/majlis/cost";
import { TranslationCache } from "@/lib/translate/cache";
import { type DayBudget, databaseDayBudget, memoryDayBudget } from "@/lib/translate/dayBudget";
import { createTranslateHandler } from "@/lib/translate/handler";
import {
  ADDRESS_DAY_SHARE,
  DEFAULT_DAY_CAP_USD,
  DEFAULT_TRANSLATE_MODEL,
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  MAX_CACHED_LINES,
  MOST_DAY_CAP_USD,
  VISITOR_CHAR_LIMIT,
  VISITOR_LIMIT,
  VISITOR_WINDOW_MS,
} from "@/lib/translate/limits";
import { createOpenAIMeteredTranslator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import seed from "@/lib/translate/seed.json";

// Builds the one handler this server uses, from its environment:
//
//   OPENAI_API_KEY              the key, server only. Without it the route
//                               answers 503 and the page shows captions
//                               without English.
//   RAWI_TRANSLATE_MODEL        optional model name.
//   OPENAI_BASE_URL             optional, used by tests to point at a stand-in.
//   SUPABASE_URL                the database that counts today's spending for
//   SUPABASE_SECRET_KEY         every server. Without them (local runs and
//                               preview builds) each server counts its own.
//                               The secret key also keys the hash the
//                               database keeps instead of an address.
//   RAWI_TRANSLATE_DAY_CAP_USD  optional cap for a day, 0 to 20 US dollars;
//                               1 when it is not set or not a number in range.
//                               One address may spend ADDRESS_DAY_SHARE of it.

let handler: ((request: Request) => Promise<Response>) | null = null;

export function dayCapFromEnv(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return DEFAULT_DAY_CAP_USD;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > MOST_DAY_CAP_USD) {
    return DEFAULT_DAY_CAP_USD;
  }
  return amount;
}

function dayBudgetFromEnv(env: NodeJS.ProcessEnv): DayBudget {
  const capMicroUsd = usdToMicroUsd(dayCapFromEnv(env.RAWI_TRANSLATE_DAY_CAP_USD));
  const addressCapMicroUsd = Math.floor(capMicroUsd * ADDRESS_DAY_SHARE);
  const url = env.SUPABASE_URL?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  if (url && secretKey) {
    return databaseDayBudget({ url, secretKey, capMicroUsd, addressCapMicroUsd });
  }
  console.warn("translate: no database is set, so this server counts the day's spending alone.");
  return memoryDayBudget(capMicroUsd, addressCapMicroUsd, () => Date.now());
}

export function translateHandler(): (request: Request) => Promise<Response> {
  if (handler !== null) return handler;
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = process.env.RAWI_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL;
  handler = createTranslateHandler({
    translator: apiKey
      ? createOpenAIMeteredTranslator({
          apiKey,
          model,
          baseUrl: process.env.OPENAI_BASE_URL?.trim() || undefined,
        })
      : null,
    model,
    cache: new TranslationCache(MAX_CACHED_LINES, seed as Record<string, string>),
    visitorLimiter: new FixedWindowLimiter(VISITOR_LIMIT, VISITOR_WINDOW_MS),
    visitorCharLimiter: new FixedWindowLimiter(VISITOR_CHAR_LIMIT, VISITOR_WINDOW_MS),
    globalLimiter: new FixedWindowLimiter(GLOBAL_LIMIT, GLOBAL_WINDOW_MS),
    dayBudget: dayBudgetFromEnv(process.env),
    now: () => Date.now(),
    log: (message) => console.error(message),
  });
  return handler;
}
