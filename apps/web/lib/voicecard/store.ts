import {
  AUDIO_LINK_SECONDS,
  CARDS_BUCKET,
  CARDS_TABLE,
  MAX_AUDIO_BYTES,
} from "@/lib/voicecard/limits";
import type { WovenPattern } from "@/lib/voicecard/pattern";
import type { Supabase } from "@/lib/voicecard/supabase";
import type { CardLine } from "@/lib/voicecard/types";

// Reads and writes Voice cards in Supabase: the voice_cards table and the
// voice-cards bucket. Nothing here reaches the speech service.

export type NewCardRow = {
  id: string;
  consent_given: true;
  consent_version: string;
  consent_language: "ar" | "en";
  owner_token_hash: string;
  speaker_name: string;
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
  speaker_name: string;
  place: string | null;
  whatsapp: string | null;
  model_id: string;
  duration: number;
  lines: CardLine[];
  terms: string[];
  pattern: WovenPattern;
};

const PUBLIC_COLUMNS =
  "id,published_at,speaker_name,place,whatsapp,model_id,duration,lines,terms,pattern";

export function audioPathFor(id: string): string {
  return `cards/${id}.wav`;
}

export type CardStore = ReturnType<typeof createCardStore>;

export function createCardStore(supabase: Supabase) {
  return {
    countSince(isoTime: string): Promise<number> {
      return supabase.count(CARDS_TABLE, { select: "id", created_at: `gte.${isoTime}` });
    },

    countAll(): Promise<number> {
      return supabase.count(CARDS_TABLE, { select: "id" });
    },

    insert(row: NewCardRow): Promise<void> {
      return supabase.insert(CARDS_TABLE, row);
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

    removeAudio(paths: string[]): Promise<void> {
      return supabase.removeObjects(CARDS_BUCKET, paths);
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

    async deleteStale(ids: string[], beforeIso: string): Promise<void> {
      if (ids.length === 0) return;
      await supabase.remove(CARDS_TABLE, {
        id: `in.(${ids.join(",")})`,
        status: "eq.uploading",
        created_at: `lt.${beforeIso}`,
        select: "id",
      });
    },
  };
}
