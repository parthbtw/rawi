import { TranslationCache } from "@/lib/translate/cache";
import {
  MAX_BODY_BYTES,
  MAX_CHARS_PER_LINE,
  MAX_CHARS_PER_REQUEST,
  MAX_CONTEXT_CHARS,
  MAX_LINES_PER_REQUEST,
} from "@/lib/translate/limits";
import { type Booking, type DayBudget, shareAddress } from "@/lib/translate/dayBudget";
import {
  costOf,
  type MeteredTranslator,
  reserveFor,
  type Translation,
  TranslatorError,
} from "@/lib/translate/openai";
import type { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import type {
  TranslateErrorBody,
  TranslateErrorCode,
  TranslateLine,
  TranslateResponse,
} from "@/lib/translate/types";

// The logic of POST /api/translate, with everything it depends on passed in
// so tests can run it with a stand-in for OpenAI and a clock they control.

export type TranslateDeps = {
  // Null when no OpenAI key is configured.
  translator: MeteredTranslator | null;
  model: string;
  cache: TranslationCache;
  visitorLimiter: FixedWindowLimiter;
  // Characters of Arabic each visitor sends to OpenAI.
  visitorCharLimiter: FixedWindowLimiter;
  globalLimiter: FixedWindowLimiter;
  // What OpenAI may cost today, for everyone together and for one address.
  dayBudget: DayBudget;
  now: () => number;
  log?: (message: string) => void;
};

const GLOBAL_KEY = "all";

function errorResponse(
  status: number,
  code: TranslateErrorCode,
  message: string,
  headers: Record<string, string> = {},
): Response {
  const body: TranslateErrorBody = { error: { code, message } };
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

// The visitor's address as the hosting platform reports it. Vercel sets
// these headers itself and overwrites anything the visitor sends.
export function visitorKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "unknown";
}

// A browser always names the page's origin on a POST. Calls from pages on
// other sites are refused, so no other site can spend this route's budget
// from its visitors' browsers.
function isCrossSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

type ParsedLines =
  // context: the line said before the first line, or "" (types.ts).
  | { ok: true; lines: TranslateLine[]; context: string }
  | { ok: false; status: number; code: TranslateErrorCode; message: string };

export function parseLines(raw: string): ParsedLines {
  const invalid = (message: string): ParsedLines => ({
    ok: false,
    status: 400,
    code: "invalid_request",
    message,
  });
  const tooLarge = (message: string): ParsedLines => ({
    ok: false,
    status: 413,
    code: "request_too_large",
    message,
  });

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid("The body must be JSON.");
  }
  if (typeof data !== "object" || data === null || !("lines" in data)) {
    return invalid("The body must have a lines array.");
  }
  const { lines, context = "" } = data as { lines: unknown; context?: unknown };
  if (typeof context !== "string") {
    return invalid("The context must be text.");
  }
  if (context.length > MAX_CONTEXT_CHARS) {
    return tooLarge(`The context can have at most ${MAX_CONTEXT_CHARS} characters.`);
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    return invalid("The lines array must have at least one line.");
  }
  if (lines.length > MAX_LINES_PER_REQUEST) {
    return tooLarge(`Send at most ${MAX_LINES_PER_REQUEST} lines in one request.`);
  }

  const parsed: TranslateLine[] = [];
  const seen = new Set<number>();
  let total = 0;
  for (const line of lines) {
    if (typeof line !== "object" || line === null) {
      return invalid("Every line must be an object with id and text.");
    }
    const { id, text } = line as { id: unknown; text: unknown };
    if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || seen.has(id)) {
      return invalid("Every line needs its own whole number id.");
    }
    if (typeof text !== "string" || text.trim() === "") {
      return invalid("Every line needs text.");
    }
    if (text.length > MAX_CHARS_PER_LINE) {
      return tooLarge(`A line can have at most ${MAX_CHARS_PER_LINE} characters.`);
    }
    total += text.length;
    seen.add(id);
    parsed.push({ id, text });
  }
  if (total > MAX_CHARS_PER_REQUEST) {
    return tooLarge(
      `One request can have at most ${MAX_CHARS_PER_REQUEST} characters in total.`,
    );
  }
  return { ok: true, lines: parsed, context: context.trim() };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

// What a call that failed cost: nothing when OpenAI refused it, its usage
// when OpenAI answered, and otherwise the whole reservation, because a call
// that broke off may still have run.
export function failedCallCost(model: string, error: unknown, reserved: number): number {
  if (!(error instanceof TranslatorError) || error.cost === "unknown") return reserved;
  if (error.cost === "none") return 0;
  return costOf(model, error.cost);
}

// Settles a reservation. When the database cannot be reached the whole
// reservation stays counted, which only makes the cap stricter.
async function settle(
  deps: TranslateDeps,
  day: string,
  address: string,
  reserved: number,
  actual: number,
) {
  if (actual === reserved) return;
  try {
    await deps.dayBudget.settle(day, address, reserved, actual);
  } catch (error) {
    deps.log?.(`translate: ${messageOf(error)}`);
  }
}

export function createTranslateHandler(deps: TranslateDeps) {
  return async function handleTranslate(request: Request): Promise<Response> {
    if (isCrossSite(request)) {
      return errorResponse(403, "invalid_request", "This route only serves its own pages.");
    }
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return errorResponse(400, "invalid_request", "Send JSON.");
    }
    const raw = await readBody(request);
    if (raw === null) {
      return errorResponse(413, "request_too_large", "The request body is too large.");
    }
    const parsed = parseLines(raw);
    if (!parsed.ok) {
      return errorResponse(parsed.status, parsed.code, parsed.message);
    }

    const english = new Map<number, string>();
    const missing: TranslateLine[] = [];
    for (const line of parsed.lines) {
      const cached = deps.cache.get(line.text);
      if (cached === undefined) missing.push(line);
      else english.set(line.id, cached);
    }

    if (missing.length > 0) {
      if (deps.translator === null) {
        return errorResponse(
          503,
          "translation_unavailable",
          "Translation is not set up on this server.",
        );
      }
      const now = deps.now();
      const visitor = visitorKey(request);
      const visitorCheck = deps.visitorLimiter.peek(visitor, now);
      if (!visitorCheck.allowed) {
        return errorResponse(
          429,
          "rate_limited",
          "Too many translation requests from this device. Try again in a few minutes.",
          { "Retry-After": String(visitorCheck.retryAfterSeconds) },
        );
      }
      // The line said before the first line sent to OpenAI goes with it, so
      // a name or a meaning carries over. The cache stays keyed by the line
      // alone, so stored lines are found whatever came before them.
      const first = parsed.lines.indexOf(missing[0]);
      const before = (first > 0 ? parsed.lines[first - 1].text : parsed.context).slice(-MAX_CONTEXT_CHARS);
      const chars = missing.reduce((sum, line) => sum + line.text.length, before.length);
      const charCheck = deps.visitorCharLimiter.peek(visitor, now, chars);
      if (!charCheck.allowed) {
        return errorResponse(
          429,
          "rate_limited",
          "Too much text to translate from this device. Try again in a few minutes.",
          { "Retry-After": String(charCheck.retryAfterSeconds) },
        );
      }
      const globalCheck = deps.globalLimiter.peek(GLOBAL_KEY, now);
      if (!globalCheck.allowed) {
        return errorResponse(
          429,
          "rate_limited",
          "Translation is busy right now. Try again later.",
          { "Retry-After": String(globalCheck.retryAfterSeconds) },
        );
      }
      // Count before calling OpenAI, so a failed or slow call still counts.
      deps.visitorLimiter.hit(visitor, now);
      deps.visitorCharLimiter.hit(visitor, now, chars);
      deps.globalLimiter.hit(GLOBAL_KEY, now);

      // Reserve the most this call can cost from today's budget for
      // everyone and from this address's share of it. When the database
      // cannot say, nothing is sent to OpenAI.
      const texts = missing.map((line) => line.text);
      const reserved = reserveFor(deps.model, texts, before);
      const address = shareAddress(visitor);
      let booking: Booking;
      try {
        booking = await deps.dayBudget.reserve(reserved, address);
      } catch (error) {
        deps.log?.(`translate: ${messageOf(error)}`);
        return errorResponse(
          503,
          "translation_failed",
          "Could not check today's translation budget. Try again.",
        );
      }
      if (!booking.ok) {
        // Pages show the same note for both caps: English stops until
        // tomorrow and the Arabic captions carry on.
        return errorResponse(
          429,
          "daily_limit",
          booking.reason === "address"
            ? "English lines have stopped until tomorrow: this network has used its share of today's translation budget."
            : "English lines have stopped until tomorrow: today's translation budget is used up.",
          { "Retry-After": String(booking.retryAfterSeconds) },
        );
      }

      let translation: Translation;
      try {
        translation = await deps.translator(texts, before);
      } catch (error) {
        deps.log?.(`translate: ${messageOf(error)}`);
        await settle(
          deps,
          booking.day,
          address,
          reserved,
          failedCallCost(deps.model, error, reserved),
        );
        return errorResponse(
          502,
          "translation_failed",
          "The translation service did not answer. Try again.",
        );
      }
      const actual =
        translation.usage === null ? reserved : costOf(deps.model, translation.usage);
      await settle(deps, booking.day, address, reserved, actual);
      missing.forEach((line, index) => {
        const text = translation.lines[index];
        english.set(line.id, text);
        if (text !== "") deps.cache.set(line.text, text);
      });
    }

    const body: TranslateResponse = {
      model: deps.model,
      lines: parsed.lines.map((line) => ({
        id: line.id,
        text_en: english.get(line.id) ?? "",
      })),
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  };
}
