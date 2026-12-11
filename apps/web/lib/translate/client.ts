import type { Segment } from "@/lib/asr/contract";
import {
  MAX_CHARS_PER_LINE,
  MAX_CHARS_PER_REQUEST,
  MAX_LINES_PER_REQUEST,
} from "@/lib/translate/limits";
import type {
  TranslateErrorCode,
  TranslateLine,
  TranslateResponse,
} from "@/lib/translate/types";

// Groups caption lines into requests that fit the limits of
// POST /api/translate. Lines too long for the route are left out and
// returned separately.
export function planBatches(segments: readonly Segment[]): {
  batches: TranslateLine[][];
  skipped: number[];
} {
  const batches: TranslateLine[][] = [];
  const skipped: number[] = [];
  let current: TranslateLine[] = [];
  let chars = 0;
  for (const segment of segments) {
    if (segment.text.length > MAX_CHARS_PER_LINE || segment.text.trim() === "") {
      skipped.push(segment.id);
      continue;
    }
    if (
      current.length >= MAX_LINES_PER_REQUEST ||
      chars + segment.text.length > MAX_CHARS_PER_REQUEST
    ) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push({ id: segment.id, text: segment.text });
    chars += segment.text.length;
  }
  if (current.length > 0) batches.push(current);
  return { batches, skipped };
}

export type BatchResult =
  | { ok: true; model: string; lines: { id: number; text_en: string }[] }
  | { ok: false; code: TranslateErrorCode | "network"; message: string };

const FALLBACK_MESSAGE = "English lines are not available right now.";

export async function translateBatch(
  lines: TranslateLine[],
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<BatchResult> {
  let response: Response;
  try {
    response = await fetchImpl("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ok: false, code: "network", message: FALLBACK_MESSAGE };
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: TranslateErrorCode; message?: string } } | null)
      ?.error;
    return {
      ok: false,
      code: error?.code ?? "translation_failed",
      message: error?.message ?? FALLBACK_MESSAGE,
    };
  }
  const data = payload as TranslateResponse | null;
  if (!data || !Array.isArray(data.lines)) {
    return { ok: false, code: "translation_failed", message: FALLBACK_MESSAGE };
  }
  return { ok: true, model: String(data.model ?? ""), lines: data.lines };
}
