import {
  AUDIO_LINK_SECONDS,
  CARD_CREATIONS_TABLE,
  CARDS_BUCKET,
  CARDS_TABLE,
  MAX_AUDIO_BYTES,
} from "@/lib/voicecard/limits";
import type { WovenPattern } from "@/lib/voicecard/pattern";
import { type Supabase, SupabaseError } from "@/lib/voicecard/supabase";
import type { CardKind, CardLine } from "@/lib/voicecard/types";
import { isCardId } from "@/lib/voicecard/validate";
import { encodeWav } from "@/lib/voicecard/wav";

// Reads and writes Voice cards in Supabase: the voice_cards table and the
// voice-cards bucket. Nothing here reaches the speech service.

export type NewCardRow = {
  id: string;
  consent_given: true;
  consent_version: string;
  consent_language: "ar" | "en";
  owner_token_hash: string;
  kind: CardKind;
  speaker_name: string;
  offer: string | null;
  place: string;
  whatsapp: string | null;
  model_id: string;
  lines: CardLine[];
  terms: string[];
  audio_path: string;
};

export type OwnerCardRow = {
  id: string;
  status: "uploading" | "published";
  audio_path: string;
  lines: CardLine[];
};

export type PublishedCardRow = {
  id: string;
  published_at: string;
  kind: CardKind;
  speaker_name: string;
  offer: string | null;
  place: string | null;
  whatsapp: string | null;
  model_id: string;
  duration: number;
  lines: CardLine[];
  terms: string[];
  pattern: WovenPattern;
};

const PUBLIC_COLUMNS =
  "id,published_at,kind,speaker_name,offer,place,whatsapp,model_id,duration,lines,terms,pattern";

export const AUDIO_FOLDER = "cards";

export function audioPathFor(id: string): string {
  return `${AUDIO_FOLDER}/${id}.wav`;
}

// A recording file in the bucket, by the card id in its name.
export type AudioFile = { id: string; path: string; createdAt: number };

// What a deleted card leaves in place of its recording: a WAV header with
// no sound (44 bytes).
export const EMPTY_WAV = encodeWav(new Int16Array(0), 16000);

// Ids per query when checking which files still have a card.
const IDS_PER_QUERY = 100;

// The error code the database gives when a new card would pass the caps on
// new cards (voice_cards_within_limits in the cards migration).
export const CARDS_FULL_CODE = "PT429";

export type CardStore = ReturnType<typeof createCardStore>;

export function createCardStore(supabase: Supabase) {
  return {
    // Cards made since the time given, deleted ones included: the database
    // keeps the time of each new card for a day.
    countSince(isoTime: string): Promise<number> {
      return supabase.count(CARD_CREATIONS_TABLE, {
        select: "created_at",
        created_at: `gte.${isoTime}`,
      });
    },

    countAll(): Promise<number> {
      return supabase.count(CARDS_TABLE, { select: "id" });
    },

    // "full" when the database refuses the card because the caps on new
    // cards are reached. It checks them in the insert, under a lock.
    async insert(row: NewCardRow): Promise<"inserted" | "full"> {
      try {
        await supabase.insert(CARDS_TABLE, row);
        return "inserted";
      } catch (error) {
        if (error instanceof SupabaseError && error.code === CARDS_FULL_CODE) return "full";
        throw error;
      }
    },

    uploadUrl(path: string): Promise<string> {
      return supabase.signUpload(CARDS_BUCKET, path);
    },

    async findForOwner(id: string, tokenHash: string): Promise<OwnerCardRow | null> {
      const rows = await supabase.select<OwnerCardRow>(CARDS_TABLE, {
        select: "id,status,audio_path,lines",
        id: `eq.${id}`,
        owner_token_hash: `eq.${tokenHash}`,
      });
      return rows[0] ?? null;
    },

    downloadAudio(path: string): Promise<Uint8Array | null> {
      return supabase.download(CARDS_BUCKET, path, MAX_AUDIO_BYTES);
    },

    async publish(
      id: string,
      tokenHash: string,
      values: {
        published_at: string;
        audio_bytes: number;
        duration: number;
        pattern: WovenPattern;
        lines: CardLine[];
        terms: string[];
      },
    ): Promise<PublishedCardRow | null> {
      const rows = await supabase.update<PublishedCardRow>(
        CARDS_TABLE,
        {
          id: `eq.${id}`,
          owner_token_hash: `eq.${tokenHash}`,
          status: "eq.uploading",
          select: PUBLIC_COLUMNS,
        },
        { status: "published", ...values },
      );
      return rows[0] ?? null;
    },

    // Saves the lines with their English, once the card is public. Null
    // when the card is gone.
    async addTranslations(
      id: string,
      tokenHash: string,
      lines: CardLine[],
    ): Promise<PublishedCardRow | null> {
      const rows = await supabase.update<PublishedCardRow>(
        CARDS_TABLE,
        {
          id: `eq.${id}`,
          owner_token_hash: `eq.${tokenHash}`,
          status: "eq.published",
          select: PUBLIC_COLUMNS,
        },
        { lines },
      );
      return rows[0] ?? null;
    },

    async findPublished(id: string): Promise<PublishedCardRow | null> {
      const rows = await supabase.select<PublishedCardRow>(CARDS_TABLE, {
        select: PUBLIC_COLUMNS,
        id: `eq.${id}`,
        status: "eq.published",
      });
      return rows[0] ?? null;
    },

    async publishedAudioPath(id: string): Promise<string | null> {
      const rows = await supabase.select<{ audio_path: string }>(CARDS_TABLE, {
        select: "audio_path",
        id: `eq.${id}`,
        status: "eq.published",
      });
      return rows[0]?.audio_path ?? null;
    },

    audioLink(path: string): Promise<string> {
      return supabase.signDownload(CARDS_BUCKET, path, AUDIO_LINK_SECONDS);
    },

    async removeAudio(paths: string[]): Promise<void> {
      for (let i = 0; i < paths.length; i += IDS_PER_QUERY) {
        await supabase.removeObjects(CARDS_BUCKET, paths.slice(i, i + IDS_PER_QUERY));
      }
    },

    // Puts an empty WAV where a deleted card's recording was. An upload
    // link cannot replace a file, so the card's link stores nothing more.
    blockUpload(path: string): Promise<void> {
      return supabase.put(CARDS_BUCKET, path, EMPTY_WAV, "audio/wav");
    },

    // Recording files, oldest first. Names that are not a card id are
    // left out, so they are never removed by mistake.
    async audioFiles(limit: number): Promise<AudioFile[]> {
      const objects = await supabase.list(CARDS_BUCKET, AUDIO_FOLDER, limit);
      const files: AudioFile[] = [];
      for (const object of objects) {
        const id = object.name.endsWith(".wav") ? object.name.slice(0, -4) : "";
        const createdAt = Date.parse(object.created_at ?? "");
        if (!isCardId(id) || !Number.isFinite(createdAt)) continue;
        files.push({ id, path: audioPathFor(id), createdAt });
      }
      return files;
    },

    // The ids, of those given, that still have a card row.
    async existingIds(ids: string[]): Promise<Set<string>> {
      const found = new Set<string>();
      for (let i = 0; i < ids.length; i += IDS_PER_QUERY) {
        const batch = ids.slice(i, i + IDS_PER_QUERY);
        const rows = await supabase.select<{ id: string }>(CARDS_TABLE, {
          select: "id",
          id: `in.(${batch.join(",")})`,
        });
        for (const row of rows) found.add(row.id);
      }
      return found;
    },

    async deleteRow(id: string, tokenHash: string): Promise<boolean> {
      const rows = await supabase.remove<{ id: string }>(CARDS_TABLE, {
        id: `eq.${id}`,
        owner_token_hash: `eq.${tokenHash}`,
        select: "id",
      });
      return rows.length > 0;
    },

    staleUploads(beforeIso: string, limit: number) {
      return supabase.select<{ id: string; audio_path: string }>(CARDS_TABLE, {
        select: "id,audio_path",
        status: "eq.uploading",
        created_at: `lt.${beforeIso}`,
        order: "created_at.asc",
        limit: String(limit),
      });
    },

    // Deletes the cards given that are still uploading and older than the
    // time given, and answers the ones it deleted. A card published since
    // it was found is left alone.
    async deleteStale(
      ids: string[],
      beforeIso: string,
    ): Promise<{ id: string; audio_path: string }[]> {
      if (ids.length === 0) return [];
      return supabase.remove<{ id: string; audio_path: string }>(CARDS_TABLE, {
        id: `in.(${ids.join(",")})`,
        status: "eq.uploading",
        created_at: `lt.${beforeIso}`,
        select: "id,audio_path",
      });
    },
  };
}
