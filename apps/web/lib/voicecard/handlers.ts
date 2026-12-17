import { unstable_rethrow } from "next/navigation";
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
  ORPHAN_AUDIO_AGE_MS,
  ORPHAN_LIST_LIMIT,
  ORPHAN_SWEEP_EVERY_MS,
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

export type CardLookup =
  | { found: true; card: PublicCard }
  | { found: false; reason: "not_found" | "unavailable" | "failed" };

function noStore(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function unavailable(): Response {
  return errorResponse(503, "cards_unavailable", "Voice cards are not set up on this server.");
}

function notFound(): Response {
  return errorResponse(404, "not_found", "There is no card here. It may have been deleted.");
}

function cardsFull(): Response {
  return errorResponse(
    429,
    "cards_full",
    "Rawi cannot take more Voice cards right now. Try again tomorrow.",
  );
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function termsOf(text: string): string[] {
  return [...new Set(findTermSpans(text).map((span) => span.termId))];
}

export function toPublicCard(row: PublishedCardRow): PublicCard {
  // The table keeps the two together: a stall card always has an offer and
  // a person card never has one.
  const kind =
    row.kind === "stall" && row.offer !== null
      ? { kind: "stall" as const, offer: row.offer }
      : { kind: "person" as const, offer: null };
  return {
    id: row.id,
    example: false,
    voice: null,
    published_at: row.published_at,
    ...kind,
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
  // The rows go first, and only rows still uploading, so a card published
  // after it was found here keeps its recording. Audio left behind when
  // removing it fails has no card, and removeOrphanAudio removes it later.
  // A failure here never stops the request that triggered it.
  async function removeStaleUploads(store: CardStore): Promise<void> {
    const before = new Date(deps.now() - STALE_UPLOAD_MS).toISOString();
    try {
      const stale = await store.staleUploads(before, STALE_BATCH);
      if (stale.length === 0) return;
      const deleted = await store.deleteStale(
        stale.map((card) => card.id),
        before,
      );
      await store.removeAudio(deleted.map((card) => card.audio_path));
    } catch (error) {
      log(`cleaning up old uploads failed: ${message(error)}`);
    }
  }

  // Removes recordings that have no card any more, once their upload link
  // has stopped working. A card's row is always made before its upload
  // link, so a file with no row is left over from a deleted card. Only
  // files older than the link are removed: until then the empty file a
  // deleted card leaves must stay, or its link could store a new file.
  let lastOrphanSweep = Number.NEGATIVE_INFINITY;
  async function removeOrphanAudio(store: CardStore): Promise<void> {
    const now = deps.now();
    if (now - lastOrphanSweep < ORPHAN_SWEEP_EVERY_MS) return;
    lastOrphanSweep = now;
    try {
      const old = (await store.audioFiles(ORPHAN_LIST_LIMIT)).filter(
        (file) => file.createdAt < now - ORPHAN_AUDIO_AGE_MS,
      );
      if (old.length === 0) return;
      const owned = await store.existingIds(old.map((file) => file.id));
      const orphans = old.filter((file) => !owned.has(file.id)).map((file) => file.path);
      if (orphans.length > 0) await store.removeAudio(orphans);
    } catch (error) {
      log(`removing recordings without a card failed: ${message(error)}`);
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
    // Counted before anything below waits, so requests that arrive together
    // from one address cannot all pass the check.
    deps.createLimiter.hit(visitor, now);

    await removeStaleUploads(store);
    await removeOrphanAudio(store);
    // A quick count that answers without an insert when the caps are
    // plainly reached. Requests that arrive together can all pass it, so
    // the database checks the caps again in the insert, under a lock.
    try {
      const [today, stored] = await Promise.all([
        store.countSince(new Date(now - DAY_MS).toISOString()),
        store.countAll(),
      ]);
      if (today >= MAX_CARDS_PER_DAY || stored >= MAX_CARDS_STORED) return cardsFull();
    } catch (error) {
      log(`counting cards failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not save the card. Try again.");
    }

    const value = parsed.value;
    const id = deps.newId();
    const ownerToken = deps.newToken();
    const lines: CardLine[] = value.lines.map((line) => ({
      ...line,
      terms: termsOf(line.text_ar),
      translations: {},
    }));
    const audioPath = audioPathFor(id);
    let inserted: "inserted" | "full";
    try {
      inserted = await store.insert({
        id,
        consent_given: true,
        consent_version: value.consentVersion,
        consent_language: value.consentLanguage,
        owner_token_hash: await hashOwnerToken(ownerToken),
        kind: value.kind,
        speaker_name: value.speakerName,
        offer: value.offer,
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
    if (inserted === "full") return cardsFull();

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

    // The card goes public in Arabic first. Only the request that switches
    // it from uploading to published goes on to add English, so a publish
    // pressed twice, or retried, never pays for a second translation.
    let row: PublishedCardRow | null;
    try {
      row = await store.publish(id, tokenHash, {
        published_at: new Date(deps.now()).toISOString(),
        audio_bytes: bytes.length,
        duration: Math.round(duration * 1000) / 1000,
        pattern: wovenPattern(samples, CARD_SAMPLE_RATE),
        lines: card.lines,
        terms: [...new Set(card.lines.flatMap((line) => line.terms))],
      });
    } catch (error) {
      log(`publishing a card failed: ${message(error)}`);
      return errorResponse(502, "database_failed", "Rawi could not publish the card. Try again.");
    }
    // Null means another request published it a moment earlier. That
    // request adds the English.
    if (row === null) return readPublished(store, id);
    const withEnglish = await addEnglish(store, row, tokenHash);
    // Null means the owner deleted the card while it was being translated.
    if (withEnglish === null) return notFound();
    return noStore(toPublicCard(withEnglish));
  }

  // Adds the English lines to a card that was just published. If
  // translating or saving fails, the card stays public in Arabic only.
  async function addEnglish(
    store: CardStore,
    row: PublishedCardRow,
    tokenHash: string,
  ): Promise<PublishedCardRow | null> {
    if (deps.translator === null || row.lines.length === 0) return row;
    let english: string[];
    try {
      english = await deps.translator(row.lines.map((line) => line.text_ar));
    } catch (error) {
      log(`translating a card failed: ${message(error)}`);
      return row;
    }
    let changed = false;
    const lines = row.lines.map((line, index) => {
      const text = english[index];
      if (!text) return line;
      changed = true;
      return { ...line, translations: { ...line.translations, en: text } };
    });
    if (!changed) return row;
    try {
      return await store.addTranslations(row.id, tokenHash, lines);
    } catch (error) {
      log(`saving the English lines failed: ${message(error)}`);
      return row;
    }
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

  // A card as anyone may read it, for the card route and the card page.
  // Reads the database or the built in examples, never the speech service.
  async function findCard(id: string): Promise<CardLookup> {
    if (isExampleCardId(id)) {
      const card = exampleCard(id, deps.samplesBaseUrl);
      return card === null ? { found: false, reason: "not_found" } : { found: true, card };
    }
    if (!isCardId(id)) return { found: false, reason: "not_found" };
    const store = deps.store;
    if (store === null) return { found: false, reason: "unavailable" };
    try {
      const row = await store.findPublished(id);
      return row === null
        ? { found: false, reason: "not_found" }
        : { found: true, card: toPublicCard(row) };
    } catch (error) {
      // Next.js ending its prerender of the card page is not a failed read:
      // its error goes back to Next.js.
      unstable_rethrow(error);
      log(`reading a card failed: ${message(error)}`);
      return { found: false, reason: "failed" };
    }
  }

  // GET /api/cards/{id}
  async function read(_request: Request, id: string): Promise<Response> {
    const lookup = await findCard(id);
    if (lookup.found) return noStore(lookup.card);
    if (lookup.reason === "unavailable") return unavailable();
    if (lookup.reason === "failed") {
      return errorResponse(502, "database_failed", "Rawi could not read the card. Try again.");
    }
    return notFound();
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
      // An empty file takes the recording's place until the card's upload
      // link stops working, so the link cannot store a file with no card.
      // If that fails, the card is still deleted, and removeOrphanAudio
      // removes anything the link stores once the link has stopped working.
      try {
        await store.blockUpload(card.audio_path);
      } catch (error) {
        log(`blocking the upload link failed: ${message(error)}`);
      }
      await store.deleteRow(id, tokenHash);
    } catch (error) {
      log(`deleting a card failed: ${message(error)}`);
      return errorResponse(502, "storage_failed", "Rawi could not delete the card. Try again.");
    }
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  return { create, publish, read, audio, remove, findCard };
}
