// Limits of POST /api/translate. The address is public, so these numbers cap
// what one request, one visitor and one day can cost. The day's spending cap
// is counted in the database, so it holds for all of the route's servers
// together (dayBudget.ts). The other limits are counted in each server's
// memory (rateLimit.ts).

// One request.
export const MAX_LINES_PER_REQUEST = 20;
export const MAX_CHARS_PER_LINE = 1000;
export const MAX_CHARS_PER_REQUEST = 6000;
export const MAX_BODY_BYTES = 32 * 1024;
// The line said before a request's first line, sent with it so a name or
// a meaning carries over (app/listen/translation.ts). It is never
// translated, and pages send only its last MAX_CONTEXT_CHARS characters.
export const MAX_CONTEXT_CHARS = 300;

// One visitor (by IP address) in 10 minutes: requests that reach OpenAI,
// and the characters of Arabic in them. Phones on one Wi-Fi share an
// address, so this is sized for 5 people in Listen at once. One phone in
// Listen makes at most 186 requests in 10 minutes
// (app/listen/translation.ts), so 5 make at most 930, and the rest leaves
// room for Clip sessions. Ten minutes of nonstop speech are about 10,000
// characters, so 5 people need about 50,000; a script filling every
// request to the size limit would send 7,200,000.
export const VISITOR_LIMIT = 1_200;
export const VISITOR_WINDOW_MS = 10 * 60 * 1000;
export const VISITOR_CHAR_LIMIT = 120_000;

// Everyone together, in one hour: requests that reach OpenAI. One phone in
// Listen makes at most 1,020 in an hour, so 10 people make at most 10,200.
export const GLOBAL_LIMIT = 12_000;
export const GLOBAL_WINDOW_MS = 60 * 60 * 1000;

// Everyone together, in one day in the UAE: what the calls to OpenAI may
// cost, in US dollars. RAWI_TRANSLATE_DAY_CAP_USD can set it, from 0 to
// MOST_DAY_CAP_USD. Once it is used up the route answers 429 daily_limit
// until midnight in the UAE, and pages show captions without English.
export const DEFAULT_DAY_CAP_USD = 1;
export const MOST_DAY_CAP_USD = 20;
// One address may spend at most this share of the day's cap, so one script
// cannot use up the day and stop English for everyone. An IPv6 address
// counts by its first 64 bits, the part one home or phone network gets.
// Everyone on one Wi-Fi shares one address and so one share. Past it the
// route answers 429 daily_limit to that address until midnight in the UAE.
export const ADDRESS_DAY_SHARE = 0.4;
// How long the database may take to answer.
export const DAY_BUDGET_TIMEOUT_MS = 5_000;

// The answer OpenAI may write for one request, in tokens: room for the JSON
// and each line, plus 2 tokens for every Arabic character (an English
// translation takes about 1 for every 3), never more than MAX_OUTPUT_TOKENS.
// So a short line cannot be made to write a long answer.
export const MAX_OUTPUT_TOKENS = 4000;
export const OUTPUT_TOKENS_BASE = 64;
export const OUTPUT_TOKENS_PER_LINE = 16;
export const OUTPUT_TOKENS_PER_CHAR = 2;
export const MAX_CHARS_PER_TRANSLATION = 3000;

// Lines kept in the server's memory so a replay costs nothing.
export const MAX_CACHED_LINES = 5000;

// How long one call to OpenAI may take.
export const OPENAI_TIMEOUT_MS = 25_000;

// Checked in OpenAI's model list on 11 December 2026.
export const DEFAULT_TRANSLATE_MODEL = "gpt-6-luna";
