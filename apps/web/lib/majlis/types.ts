// Shapes of the Majlis API and of the messages phones receive. Shared by
// the server routes, the pages and the load test. README.md in this folder
// describes each one.

// One finished caption line.
export type MajlisLine = {
  seq: number;
  // The Arabic line as the speech model wrote it.
  ar: string;
  // Translations by language code, such as { en: "...", hi: "..." }. A
  // language is missing when the line could not be translated into it.
  tr: Record<string, string>;
  // Glossary term ids found in the Arabic line.
  terms: string[];
  src: "mic" | "clip";
  start: number | null;
  end: number | null;
};

export type MajlisRoomStatus = "open" | "ended";

// What any phone in the room may know about it.
export type MajlisRoom = {
  id: string;
  code: string | null;
  topic: string;
  title: string | null;
  status: MajlisRoomStatus;
  created_at: string;
  // When the room and its text are deleted, or null once the host saved it.
  expires_at: string | null;
  saved: boolean;
  line_count: number;
  // Phones that said they were reading in the last few minutes.
  phones: number;
  // Languages lines are translated into right now.
  langs: string[];
};

// What the host's page sees in addition.
export type MajlisHostRoom = MajlisRoom & {
  code_expires_at: string;
  cap_micro_usd: number;
  spent_micro_usd: number;
  question_count: number;
};

// A visitor's question as the host sees it.
export type MajlisQuestion = {
  id: string;
  lang: string;
  // What the visitor typed, in their reading language.
  text: string;
  // The question in simple standard Arabic, or null when it could not be
  // translated.
  ar: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

// An approved question, as phones and the stage see it.
export type PublicQuestion = {
  id: string;
  lang: string;
  text: string;
  // In simple standard Arabic, or null when it could not be translated.
  ar: string | null;
  decided_at: string | null;
};

// Where a page connects for live lines. The key is the publishable key,
// which is safe to show.
export type MajlisRealtime = { url: string; key: string } | null;

// Responses.
export type CreateRoomResponse = {
  room: MajlisRoom;
  host_token: string;
  realtime: MajlisRealtime;
};

export type JoinResponse = {
  room: MajlisRoom;
  reader_id: string;
  lines: MajlisLine[];
  realtime: MajlisRealtime;
};

export type RoomResponse = {
  room: MajlisRoom;
  questions: PublicQuestion[];
  realtime: MajlisRealtime;
};

export type LinesAfterResponse = {
  room: { status: MajlisRoomStatus; line_count: number; phones: number };
  lines: MajlisLine[];
};

export type SendLinesResponse = {
  lines: MajlisLine[];
  // False when the broadcast failed. Phones still get the lines by polling,
  // and the host's page may send the same lines again.
  delivered: boolean;
  // all: every line has every language in use. partial or none: some
  // translations are missing, for the reason given.
  translated: "all" | "partial" | "none";
  reason: "budget" | "failed" | "unavailable" | null;
  phones: number;
  langs: string[];
  // Wait at least this long before the next send.
  gap_ms: number;
};

// Why a translation could not be made: no key on this server, a spending
// cap was reached, or the call failed.
export type TranslateShortfall = "unavailable" | "budget" | "failed";

export type BackfillResponse = {
  // Lines that gained the language, with all their translations.
  lines: MajlisLine[];
  // Another phone's request is translating the same lines. Ask again after
  // retry_after_ms.
  busy: boolean;
  retry_after_ms?: number;
  // More earlier lines lack the language. Ask again to get them.
  remaining: boolean;
  reason: TranslateShortfall | null;
};

export type PrepareResponse = {
  // Lines with every asked language ready in the server's cache.
  ready: number;
  total: number;
  reason: TranslateShortfall | null;
};

export type HostViewResponse = { room: MajlisHostRoom; questions: MajlisQuestion[] };

export type HostAction = "end" | "reopen" | "save" | "unsave" | "delete";

export type HostActionResponse = {
  room: MajlisRoom | null;
  deleted: boolean;
  // False when phones could not be told at once. They learn it by polling.
  delivered: boolean;
};

export type AskResponse = { question: { id: string; status: "pending" } };

export type DecideResponse = {
  question: PublicQuestion & { status: MajlisQuestion["status"] };
  changed: boolean;
  delivered: boolean;
};

// Messages on a room's private Realtime topic. Only the server sends them.
export const EVENT_LINES = "lines";
export const EVENT_QUESTION = "question";
export const EVENT_STATE = "state";

export type LinesEvent = { v: 1; lines: MajlisLine[]; phones: number };
export type QuestionEvent = { v: 1; question: PublicQuestion };
export type StateEvent = { v: 1; status: MajlisRoomStatus | "deleted" };

export type MajlisErrorCode =
  | "invalid_request"
  | "request_too_large"
  | "forbidden"
  | "not_found"
  | "room_not_found"
  | "room_full"
  | "ended"
  | "line_limit"
  | "reader_limit"
  | "room_limit"
  | "not_joined"
  | "too_soon"
  | "rate_limited"
  | "too_many_rooms"
  | "majlis_unavailable"
  | "storage_failed"
  | "server_error";

export type MajlisErrorBody = {
  error: { code: MajlisErrorCode; message: string; retry_after_ms?: number };
};
