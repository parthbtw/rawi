import { isHostToken } from "@/lib/majlis/ids";
import { MAX_BODY_BYTES } from "@/lib/majlis/limits";
import type { MajlisErrorBody, MajlisErrorCode } from "@/lib/majlis/types";

// Small HTTP helpers shared by the Majlis routes.

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export function errorResponse(
  status: number,
  code: MajlisErrorCode,
  message: string,
  retryAfterMs?: number,
): Response {
  const body: MajlisErrorBody = { error: { code, message } };
  const headers: Record<string, string> = {};
  if (retryAfterMs !== undefined) {
    body.error.retry_after_ms = retryAfterMs;
    headers["Retry-After"] = String(Math.max(1, Math.ceil(retryAfterMs / 1000)));
  }
  return json(body, status, headers);
}

// The caller's address as the hosting platform reports it. Vercel sets
// these headers itself and overwrites anything the caller sends.
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "unknown";
}

// A browser names the page's origin on every POST. Calls from pages on
// other sites are refused, so no other site can spend a room's budget from
// its visitors' browsers.
export function isCrossSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

// The host's token from "Authorization: Bearer <token>", or null.
export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (header === null) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (match === null || !isHostToken(match[1])) return null;
  return match[1];
}

export type BodyResult = { ok: true; data: unknown } | { ok: false; response: Response };

// Reads a JSON body of at most MAX_BODY_BYTES.
export async function readJson(request: Request): Promise<BodyResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return { ok: false, response: errorResponse(400, "invalid_request", "Send JSON.") };
  }
  const tooLarge = (): BodyResult => ({
    ok: false,
    response: errorResponse(413, "request_too_large", "The request body is too large."),
  });
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return tooLarge();
  if (request.body === null) {
    return { ok: false, response: errorResponse(400, "invalid_request", "The body must be JSON.") };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, data: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, response: errorResponse(400, "invalid_request", "The body must be JSON.") };
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
