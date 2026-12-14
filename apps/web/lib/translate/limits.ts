// Limits of POST /api/translate. The address is public, so every number here
// caps what one request, one visitor or one hour can cost.

// One request.
export const MAX_LINES_PER_REQUEST = 20;
export const MAX_CHARS_PER_LINE = 1000;
export const MAX_CHARS_PER_REQUEST = 6000;
export const MAX_BODY_BYTES = 32 * 1024;

// One visitor (by IP address): requests that reach OpenAI.
export const VISITOR_LIMIT = 200;
export const VISITOR_WINDOW_MS = 10 * 60 * 1000;

// Everyone together: requests that reach OpenAI.
export const GLOBAL_LIMIT = 1500;
export const GLOBAL_WINDOW_MS = 60 * 60 * 1000;

// The answer OpenAI may write for one request, in tokens.
export const MAX_OUTPUT_TOKENS = 4000;
export const MAX_CHARS_PER_TRANSLATION = 3000;

// Lines kept in the server's memory so a replay costs nothing.
export const MAX_CACHED_LINES = 5000;

// How long one call to OpenAI may take.
export const OPENAI_TIMEOUT_MS = 25_000;

// Checked in OpenAI's model list on 11 December 2026.
export const DEFAULT_TRANSLATE_MODEL = "gpt-6-luna";
