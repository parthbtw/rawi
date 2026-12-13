import { findTermSpans } from "@/lib/glossary/match";
import type { Translator } from "@/lib/translate/openai";
import type { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { exampleAudioFile, exampleCard, isExampleCardId } from "@/lib/voicecard/examples";
import { errorResponse, isCrossSite, readBody, visitorKey } from "@/lib/voicecard/http";
import {
  CARD_SAMPLE_RATE,
  MAX_AUDIO_SECONDS,
  MAX_BODY_BYTES,
  MAX_CARDS_PER_DAY,
  MAX_CARDS_STORED,
  MIN_AUDIO_SECONDS,
  STALE_BATCH,
  STALE_UPLOAD_MS,
} from "@/lib/voicecard/limits";
import { deletePathFor } from "@/lib/voicecard/owned";
import { wovenPattern } from "@/lib/voicecard/pattern";
import { type CardStore, type PublishedCardRow, audioPathFor } from "@/lib/voicecard/store";
import { hashOwnerToken, ownerTokenFrom } from "@/lib/voicecard/token";
import type { CardLine, CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
import { isCardId, parseCreateRequest } from "@/lib/voicecard/validate";
import { WavError, parseWav } from "@/lib/voicecard/wav";

// The logic of the Voice card routes, with everything they depend on passed
// in so tests can run them against stand-ins. None of these routes calls
// the speech service: the card recorder captions the audio in the browser
// before anything is stored, and reading a card never needs the model.

export type CardDeps = {
  // Null when Supabase is not set up on this server. Example cards still
  // work then.
  store: CardStore | null;
  // English translation at publishing. Null when OpenAI is not set up.
  translator: Translator | null;
  createLimiter: FixedWindowLimiter;
  samplesBaseUrl: string | null;
  now: () => number;
  newId: () => string;
  newToken: () => string;
  log?: (message: string) => void;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function noStore(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function unavailable(): Response {
  return errorResponse(503, "cards_unavailable", "Voice cards are not set up on this server.");
}

function notFound(): Response {
  return errorResponse(404, "not_found", "There is no card here. It may have been deleted.");
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function termsOf(text: string): string[] {
  return [...new Set(findTermSpans(text).map((span) => span.termId))];
}

export function toPublicCard(row: PublishedCardRow): PublicCard {
  return {
    id: row.id,
    example: false,
    voice: null,
    published_at: row.published_at,
    speaker_name: row.speaker_name,
    place: row.place,
    whatsapp: row.whatsapp,
    model_id: row.model_id,
    duration: row.duration,
    lines: row.lines.map((line) => ({
      id: line.id,
      start: line.start,
      end: line.end,
      text_ar: line.text_ar,
      edited: line.text_ar !== line.model_text_ar,
      terms: line.terms,
      translations: line.translations,
    })),
    terms: row.terms,
    pattern: row.pattern,
    audio_url: `/api/cards/${row.id}/audio`,
  };
}

export function createCardHandlers(deps: CardDeps) {
  const log = (text: string) => deps.log?.(`cards: ${text}`);

  // Removes cards that never finished uploading, with any audio they left.
  // A failure here never stops the request that triggered it.
  async function removeStaleUploads(store: CardStore): Promise<void> {
    const before = new Date(deps.now() - STALE_UPLOAD_MS).toISOString();
    try {
      const stale = await store.staleUploads(before, STALE_BATCH);
      if (stale.length === 0) return;
      await store.removeAudio(stale.map((card) => card.audio_path));
      await store.deleteStale(
        stale.map((card) => card.id),
        before,
      );
    } catch (error) {
      log(`cleaning up old uploads failed: ${message(error)}`);
    }
  }

  // POST /api/cards
  async function create(request: Request): Promise<Response> {
    if (isCrossSite(request)) {
      return errorResponse(403, "invalid_request", "This route only serves its own pages.");
    }
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return errorResponse(400, "invalid_request", "Send JSON.");
    }
    const raw = await readBody(request, MAX_BODY_BYTES);
    if (raw === null) {
      return errorResponse(413, "request_too_large", "The request body is too large.");
    }
    const parsed = parseCreateRequest(raw);
    if (!parsed.ok) return errorResponse(parsed.status, parsed.code, parsed.message);
    const store = deps.store;
    if (store === null) return unavailable();

    const now = deps.now();
    const visitor = visitorKey(request);
    const check = deps.createLimiter.peek(visitor, now);
    if (!check.allowed) {
      return errorResponse(
        429,
        "rate_limited",
        "Many cards were made from this network just now. Try again in a few minutes.",
        { "Retry-After": String(check.retryAfterSeconds) },
      );
    }

    await removeStaleUploads(store);
    try {
      const [today, stored] = await Promise.all([
        store.countSince(new Date(now - DAY_MS).toISOString()),
        store.countAll(),
      ]);
      if (today >= MAX_CARDS_PER_DAY || stored >= MAX_CARDS_STORED) {
        return errorResponse(
          429,
          "cards_full",
          "Rawi cannot take more Voice cards right now. Try again tomorrow.",
        );
      }
    } catch (error) {
      log(`counting cards failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not save the card. Try again.");
    }
    deps.createLimiter.hit(visitor, now);

    const value = parsed.value;
    const id = deps.newId();
    const ownerToken = deps.newToken();
    const lines: CardLine[] = value.lines.map((line) => ({
      ...line,
      terms: termsOf(line.text_ar),
      translations: {},
    }));
    const audioPath = audioPathFor(id);
    try {
      await store.insert({
        id,
        consent_given: true,
        consent_version: value.consentVersion,
        consent_language: value.consentLanguage,
        owner_token_hash: await hashOwnerToken(ownerToken),
        speaker_name: value.speakerName,
        place: value.place,
        whatsapp: value.whatsapp,
        model_id: value.modelId,
        lines,
        terms: [...new Set(lines.flatMap((line) => line.terms))],
        audio_path: audioPath,
      });
    } catch (error) {
      log(`adding a card failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not save the card. Try again.");
    }

    let uploadUrl: string;
    try {
      uploadUrl = await store.uploadUrl(audioPath);
    } catch (error) {
      log(`making an upload link failed: ${message(error)}`);
      try {
        await store.deleteRow(id, await hashOwnerToken(ownerToken));
      } catch (cleanup) {
        log(`removing the card after a failed upload link failed: ${message(cleanup)}`);
      }
      return errorResponse(502, "storage_failed", "Rawi could not prepare the upload. Try again.");
    }

    const body: CreateCardResponse = {
      id,
      owner_token: ownerToken,
      upload: { url: uploadUrl, method: "PUT", content_type: "audio/wav" },
      delete_path: deletePathFor(id, ownerToken),
    };
    return noStore(body, 201);
  }

  // POST /api/cards/{id}/publish
  async function publish(request: Request, id: string): Promise<Response> {
    if (isCrossSite(request)) {
      return errorResponse(403, "invalid_request", "This route only serves its own pages.");
    }
    if (!isCardId(id)) return notFound();
    const token = ownerTokenFrom(request);
    if (token === null) {
      return errorResponse(401, "invalid_request", "The owner token is missing.");
    }
    const store = deps.store;
    if (store === null) return unavailable();
    const tokenHash = await hashOwnerToken(token);

    let card;
    try {
      card = await store.findForOwner(id, tokenHash);
    } catch (error) {
      log(`reading a card failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not read the card. Try again.");
    }
    if (card === null) return notFound();
    if (card.status === "published") return readPublished(store, id);

    let bytes: Uint8Array | null;
    try {
      bytes = await store.downloadAudio(card.audio_path);
    } catch (error) {
      log(`reading the audio failed: ${message(error)}`);
      return errorResponse(502, "storage_failed", "Rawi could not read the recording. Try again.");
    }
    if (bytes === null) {
      return errorResponse(
        409,
        "audio_missing",
        "The recording has not arrived yet. Upload it, then publish.",
      );
    }

    let problem: string | null = null;
    let samples: Int16Array = new Int16Array(0);
    let duration = 0;
    try {
      const audio = parseWav(bytes);
      samples = audio.samples;
      duration = samples.length / audio.sampleRate;
      if (audio.sampleRate !== CARD_SAMPLE_RATE || audio.channels !== 1) {
        problem = "The recording must be mono WAV at 16000 samples per second.";
      } else if (duration < MIN_AUDIO_SECONDS || duration > MAX_AUDIO_SECONDS) {
        problem = "The recording must be between 1 and 60 seconds long.";
      } else if (card.lines.some((line) => line.end > duration + 1)) {
        problem = "The captions run past the end of the recording.";
      }
    } catch (error) {
      problem = error instanceof WavError ? error.message : "The recording could not be read.";
    }
    if (problem !== null) {
      // The upload link cannot replace a file, so a bad file is removed.
      // The recorder can then upload a good one with the same link while
      // the link works (2 hours).
      try {
        await store.removeAudio([card.audio_path]);
      } catch (error) {
        log(`removing a bad recording failed: ${message(error)}`);
      }
      return errorResponse(422, "audio_invalid", problem);
    }

    let lines = card.lines;
    if (deps.translator !== null) {
      try {
        const english = await deps.translator(lines.map((line) => line.text_ar));
        lines = lines.map((line, index) => ({
          ...line,
          translations: english[index] ? { ...line.translations, en: english[index] } : line.translations,
        }));
      } catch (error) {
        // The card is still published, with Arabic only.
        log(`translating a card failed: ${message(error)}`);
      }
    }

    let row: PublishedCardRow | null;
    try {
      row = await store.publish(id, tokenHash, {
        published_at: new Date(deps.now()).toISOString(),
        audio_bytes: bytes.length,
        duration: Math.round(duration * 1000) / 1000,
        pattern: wovenPattern(samples, CARD_SAMPLE_RATE),
        lines,
        terms: [...new Set(lines.flatMap((line) => line.terms))],
      });
    } catch (error) {
      log(`publishing a card failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not publish the card. Try again.");
    }
    // Null means another request published it a moment earlier.
    if (row === null) return readPublished(store, id);
    return noStore(toPublicCard(row));
  }

  async function readPublished(store: CardStore, id: string): Promise<Response> {
    try {
      const row = await store.findPublished(id);
      return row === null ? notFound() : noStore(toPublicCard(row));
    } catch (error) {
      log(`reading a card failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not read the card. Try again.");
    }
  }

  // GET /api/cards/{id}
  async function read(_request: Request, id: string): Promise<Response> {
    if (isExampleCardId(id)) return noStore(exampleCard(id, deps.samplesBaseUrl));
    if (!isCardId(id)) return notFound();
    const store = deps.store;
    if (store === null) return unavailable();
    return readPublished(store, id);
  }

  // GET /api/cards/{id}/audio: a short lived link to the recording.
  async function audio(_request: Request, id: string): Promise<Response> {
    if (isExampleCardId(id)) {
      const file = exampleAudioFile(id);
      if (deps.samplesBaseUrl === null || file === null) return notFound();
      return new Response(null, {
        status: 302,
        headers: {
          Location: `${deps.samplesBaseUrl.replace(/\/+$/, "")}/${file}`,
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
    if (!isCardId(id)) return notFound();
    const store = deps.store;
    if (store === null) return unavailable();
    try {
      const path = await store.publishedAudioPath(id);
      if (path === null) return notFound();
      const link = await store.audioLink(path);
      return new Response(null, {
        status: 302,
        // The link works for an hour; the browser may reuse this answer for
        // ten minutes.
        headers: { Location: link, "Cache-Control": "private, max-age=600" },
      });
    } catch (error) {
      log(`making an audio link failed: ${message(error)}`);
      return errorResponse(502, "storage_failed", "Rawi could not find the recording. Try again.");
    }
  }

  // DELETE /api/cards/{id}: the owner removes the card and its audio.
  async function remove(request: Request, id: string): Promise<Response> {
    if (isCrossSite(request)) {
      return errorResponse(403, "invalid_request", "This route only serves its own pages.");
    }
    if (!isCardId(id)) return notFound();
    const token = ownerTokenFrom(request);
    if (token === null) {
      return errorResponse(401, "invalid_request", "The owner token is missing.");
    }
    const store = deps.store;
    if (store === null) return unavailable();
    const tokenHash = await hashOwnerToken(token);
    try {
      const card = await store.findForOwner(id, tokenHash);
      if (card === null) return notFound();
      // Audio first: if that fails, the card stays and the owner can try
      // again with the same link.
      await store.removeAudio([card.audio_path]);
      await store.deleteRow(id, tokenHash);
    } catch (error) {
      log(`deleting a card failed: ${message(error)}`);
      return errorResponse(502, "storage_failed", "Rawi could not delete the card. Try again.");
    }
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  return { create, publish, read, audio, remove };
}
