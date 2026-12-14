import type { SupabaseServer } from "@/lib/majlis/supabase";
import type {
  MajlisHostRoom,
  MajlisLine,
  MajlisQuestion,
  MajlisRoom,
  MajlisRoomStatus,
  PublicQuestion,
} from "@/lib/majlis/types";

// Typed calls to the database functions of
// supabase/migrations/20261214020000_majlis.sql. Every function answers a
// JSON object, and { error: "..." } when the request cannot be done; those
// come back here as { ok: false }.

export type StoreFailure = {
  ok: false;
  error: string;
  retryAfterMs?: number;
  gapMs?: number;
};

export type StoreResult<T> = ({ ok: true } & T) | StoreFailure;

type RawError = { error: string; retry_after_ms?: number; gap_ms?: number };

function isRawError(value: unknown): value is RawError {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as { error: unknown }).error === "string"
  );
}

async function call<T extends object>(
  db: SupabaseServer,
  name: string,
  args: Record<string, unknown>,
): Promise<StoreResult<T>> {
  const value = await db.rpc<T | RawError>(name, args);
  if (isRawError(value)) {
    return {
      ok: false,
      error: value.error,
      retryAfterMs: value.retry_after_ms,
      gapMs: value.gap_ms,
    };
  }
  return { ok: true, ...(value as T) };
}

export type BeginLines = {
  topic: string;
  existing: MajlisLine[];
  langs: string[];
  cached: Record<string, Record<string, string>>;
  missing?: boolean;
  reserved: number;
  phones: number;
  gap_ms?: number;
};

export type NewLine = {
  seq: number;
  ar: string;
  tr: Record<string, string>;
  terms: string[];
  src: "mic" | "clip";
  start_s: number | null;
  end_s: number | null;
};

export type FreshTranslation = { text_key: string; lang: string; text_out: string };

// A clip translation made ahead of playback, kept for the room that made it.
export type CacheItem = FreshTranslation;

export type DecidedQuestion = PublicQuestion & { status: MajlisQuestion["status"] };

export function createStore(db: SupabaseServer) {
  return {
    createRoom(args: {
      codes: string[];
      topic: string;
      hostHash: string;
      title: string | null;
      stageLangs: string[];
      capMicroUsd: number;
      maxRoomsPerDay: number;
    }) {
      return call<{ room: MajlisRoom }>(db, "majlis_create_room", {
        p_codes: args.codes,
        p_topic: args.topic,
        p_host_hash: args.hostHash,
        p_title: args.title,
        p_stage_langs: args.stageLangs,
        p_cap_micro_usd: args.capMicroUsd,
        p_max_rooms_per_day: args.maxRoomsPerDay,
      });
    },

    join(args: {
      code: string;
      readerId: string;
      lang: string;
      backfill: number;
      windowS: number;
      maxReaders: number;
    }) {
      return call<{ room: MajlisRoom; lines: MajlisLine[] }>(db, "majlis_join", {
        p_code: args.code,
        p_reader_id: args.readerId,
        p_lang: args.lang,
        p_backfill: args.backfill,
        p_window_s: args.windowS,
        p_max_readers: args.maxReaders,
      });
    },

    touchReader(args: { roomId: string; readerId: string; lang: string; windowS: number }) {
      return call<{ room: MajlisRoom }>(db, "majlis_touch_reader", {
        p_room_id: args.roomId,
        p_reader_id: args.readerId,
        p_lang: args.lang,
        p_window_s: args.windowS,
      });
    },

    roomPublic(args: { roomId: string; windowS: number }) {
      return call<{ room: MajlisRoom; questions: PublicQuestion[] }>(db, "majlis_room_public", {
        p_room_id: args.roomId,
        p_window_s: args.windowS,
      });
    },

    linesAfter(args: { roomId: string; after: number; limit: number; windowS: number }) {
      return call<{
        room: { status: MajlisRoomStatus; line_count: number; phones: number };
        lines: MajlisLine[];
      }>(db, "majlis_lines_after", {
        p_room_id: args.roomId,
        p_after: args.after,
        p_limit: args.limit,
        p_window_s: args.windowS,
      });
    },

    beginLines(args: {
      roomId: string;
      hostHash: string;
      seqs: number[];
      textKeys: string[];
      reserve: number;
      dayCap: number;
      maxLines: number;
      windowS: number;
      minGapMs: number;
      msgsPerS: number;
    }) {
      return call<BeginLines>(db, "majlis_begin_lines", {
        p_room_id: args.roomId,
        p_host_hash: args.hostHash,
        p_seqs: args.seqs,
        p_text_keys: args.textKeys,
        p_reserve: args.reserve,
        p_day_cap: args.dayCap,
        p_max_lines: args.maxLines,
        p_window_s: args.windowS,
        p_min_gap_ms: args.minGapMs,
        p_msgs_per_s: args.msgsPerS,
      });
    },

    commitLines(args: {
      roomId: string;
      lines: NewLine[];
      fresh: FreshTranslation[];
      reserved: number;
      actual: number;
    }) {
      return call<{ inserted: number; lines: MajlisLine[] }>(db, "majlis_commit_lines", {
        p_room_id: args.roomId,
        p_lines: args.lines,
        p_fresh: args.fresh,
        p_reserved: args.reserved,
        p_actual: args.actual,
      });
    },

    reserve(args: { roomId: string; amount: number; dayCap: number }) {
      return db.rpc<boolean>("majlis_reserve", {
        p_room_id: args.roomId,
        p_amount: args.amount,
        p_day_cap: args.dayCap,
      });
    },

    beginBackfill(args: {
      roomId: string;
      readerId: string;
      lang: string;
      limit: number;
      claimS: number;
    }) {
      return call<{
        todo?: { seq: number; ar: string }[];
        // The claim's time, given back to addTranslations.
        claimed_at?: string;
        busy?: boolean;
        retry_after_ms?: number;
      }>(db, "majlis_begin_backfill", {
        p_room_id: args.roomId,
        p_reader_id: args.readerId,
        p_lang: args.lang,
        p_limit: args.limit,
        p_claim_s: args.claimS,
      });
    },

    addTranslations(args: {
      roomId: string;
      lang: string;
      items: { seq: number; text_out: string }[];
      reserved: number;
      actual: number;
      // The claim beginBackfill took: only that claim ends.
      claimedAt: string | null;
    }) {
      return call<{ updated: number; lines: MajlisLine[] }>(db, "majlis_add_translations", {
        p_room_id: args.roomId,
        p_lang: args.lang,
        p_items: args.items,
        p_reserved: args.reserved,
        p_actual: args.actual,
        p_claimed_at: args.claimedAt,
      });
    },

    cacheGet(args: { roomId: string; textKeys: string[]; langs: string[] }) {
      return db.rpc<Record<string, Record<string, string>>>("majlis_cache_get", {
        p_room_id: args.roomId,
        p_text_keys: args.textKeys,
        p_langs: args.langs,
      });
    },

    cachePut(args: { roomId: string; items: CacheItem[]; reserved: number; actual: number }) {
      return db.rpc<number>("majlis_cache_put", {
        p_room_id: args.roomId,
        p_items: args.items,
        p_reserved: args.reserved,
        p_actual: args.actual,
      });
    },

    hostView(args: { roomId: string; hostHash: string; windowS: number }) {
      return call<{ room: MajlisHostRoom; questions: MajlisQuestion[] }>(db, "majlis_host_view", {
        p_room_id: args.roomId,
        p_host_hash: args.hostHash,
        p_window_s: args.windowS,
      });
    },

    hostAction(args: { roomId: string; hostHash: string; action: string }) {
      return call<{ room?: MajlisRoom; deleted?: boolean; topic?: string }>(
        db,
        "majlis_host_action",
        {
          p_room_id: args.roomId,
          p_host_hash: args.hostHash,
          p_action: args.action,
        },
      );
    },

    beginQuestion(args: {
      roomId: string;
      readerId: string;
      maxPerReader: number;
      maxPerRoom: number;
      reserve: number;
      dayCap: number;
    }) {
      return call<{ reserved: number }>(db, "majlis_begin_question", {
        p_room_id: args.roomId,
        p_reader_id: args.readerId,
        p_max_per_reader: args.maxPerReader,
        p_max_per_room: args.maxPerRoom,
        p_reserve: args.reserve,
        p_day_cap: args.dayCap,
      });
    },

    commitQuestion(args: {
      roomId: string;
      readerId: string;
      lang: string;
      text: string;
      textAr: string | null;
      reserved: number;
      actual: number;
    }) {
      return call<{ id: string; status: MajlisQuestion["status"]; ar: string | null }>(
        db,
        "majlis_commit_question",
        {
          p_room_id: args.roomId,
          p_reader_id: args.readerId,
          p_lang: args.lang,
          p_text: args.text,
          p_text_ar: args.textAr,
          p_reserved: args.reserved,
          p_actual: args.actual,
        },
      );
    },

    decideQuestion(args: {
      roomId: string;
      hostHash: string;
      questionId: string;
      decision: "approved" | "rejected";
    }) {
      return call<{ changed: boolean; topic: string; question: DecidedQuestion }>(
        db,
        "majlis_decide_question",
        {
          p_room_id: args.roomId,
          p_host_hash: args.hostHash,
          p_question_id: args.questionId,
          p_decision: args.decision,
        },
      );
    },
  };
}

export type MajlisStore = ReturnType<typeof createStore>;
