import { usdToMicroUsd } from "@/lib/majlis/cost";
import { createMajlisHandlers, type MajlisHandlers } from "@/lib/majlis/handlers";
import {
  DEFAULT_DAY_CAP_USD,
  DEFAULT_MAJLIS_MODEL,
  DEFAULT_ROOM_CAP_USD,
  HOST_CALLS_PER_ADDRESS,
  HOST_CALLS_WINDOW_MS,
  READER_CALLS_PER_ADDRESS,
  READER_CALLS_WINDOW_MS,
  READS_PER_ADDRESS,
  READS_WINDOW_MS,
  ROOMS_PER_ADDRESS,
  ROOMS_PER_ADDRESS_WINDOW_MS,
  WRONG_CODES_PER_ADDRESS,
  WRONG_CODES_WINDOW_MS,
} from "@/lib/majlis/limits";
import { createOpenAIMajlisTranslator } from "@/lib/majlis/openai";
import { createStore } from "@/lib/majlis/store";
import { createSupabaseServer } from "@/lib/majlis/supabase";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";

// Builds the Majlis handlers this server uses, from its environment:
//
//   SUPABASE_URL                          the project address, server side
//   SUPABASE_SECRET_KEY                   server only. Without it, or without
//                                         SUPABASE_URL, every Majlis route
//                                         answers 503.
//   NEXT_PUBLIC_SUPABASE_URL              given to pages for live lines
//   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  given to pages for live lines
//   OPENAI_MAJLIS_API_KEY                 server only. Without it, lines go
//                                         out in Arabic only.
//   RAWI_MAJLIS_MODEL                     optional model name
//   RAWI_MAJLIS_ROOM_CAP_USD              optional spending cap per room
//   RAWI_MAJLIS_DAY_CAP_USD               optional cap for all rooms a day
//   OPENAI_BASE_URL                       optional, tests point it at a
//                                         stand-in

// A cap from the environment, or the default when unset or not a sensible
// amount, so a typo cannot lift a cap far.
export function capFromEnv(value: string | undefined, fallback: number, most: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > most) return fallback;
  return amount;
}

let handlers: MajlisHandlers | null = null;

export function majlisHandlers(): MajlisHandlers {
  if (handlers !== null) return handlers;
  const env = process.env;
  const url = env.SUPABASE_URL?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  const db = url && secretKey ? createSupabaseServer({ url, secretKey }) : null;
  const apiKey = env.OPENAI_MAJLIS_API_KEY?.trim();
  const model = env.RAWI_MAJLIS_MODEL?.trim() || DEFAULT_MAJLIS_MODEL;
  const publicUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  handlers = createMajlisHandlers({
    store: db === null ? null : createStore(db),
    broadcast: async (topic, event, payload) => {
      if (db === null) throw new Error("No database is configured.");
      await db.broadcast(topic, event, payload);
    },
    translator: apiKey
      ? createOpenAIMajlisTranslator({
          apiKey,
          model,
          baseUrl: env.OPENAI_BASE_URL?.trim() || undefined,
        })
      : null,
    realtime: publicUrl && publishableKey ? { url: publicUrl, key: publishableKey } : null,
    roomCapMicroUsd: usdToMicroUsd(
      capFromEnv(env.RAWI_MAJLIS_ROOM_CAP_USD, DEFAULT_ROOM_CAP_USD, 5),
    ),
    dayCapMicroUsd: usdToMicroUsd(capFromEnv(env.RAWI_MAJLIS_DAY_CAP_USD, DEFAULT_DAY_CAP_USD, 20)),
    limiters: {
      rooms: new FixedWindowLimiter(ROOMS_PER_ADDRESS, ROOMS_PER_ADDRESS_WINDOW_MS),
      wrongCodes: new FixedWindowLimiter(WRONG_CODES_PER_ADDRESS, WRONG_CODES_WINDOW_MS),
      readers: new FixedWindowLimiter(READER_CALLS_PER_ADDRESS, READER_CALLS_WINDOW_MS),
      reads: new FixedWindowLimiter(READS_PER_ADDRESS, READS_WINDOW_MS),
      hosts: new FixedWindowLimiter(HOST_CALLS_PER_ADDRESS, HOST_CALLS_WINDOW_MS),
    },
    now: () => Date.now(),
    log: (message) => console.error(message),
  });
  return handlers;
}
