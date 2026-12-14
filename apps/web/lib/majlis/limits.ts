// Limits of the Majlis API. Every room is reachable by anyone who has its
// code, and a hall full of phones shares one address, so the limits are set
// per room and per phone where they can be, and per address only where a
// hall could never reach them.

// Rooms.
export const MAX_TITLE_CHARS = 80;
// All rooms together, per UTC day.
export const MAX_ROOMS_PER_DAY = 40;
// Rooms one address may start in an hour.
export const ROOMS_PER_ADDRESS = 6;
export const ROOMS_PER_ADDRESS_WINDOW_MS = 60 * 60 * 1000;
// Candidate codes tried when a room starts. A code clashes only with a
// room started in the last 24 hours.
export const CODE_CANDIDATES = 8;

// Phones.
// A phone counts as reading while it was seen in this many seconds. Pages
// say they are still reading every READER_HEARTBEAT_MS.
export const READER_WINDOW_S = 150;
export const READER_HEARTBEAT_MS = 60_000;
// Phones that may ever join one room.
export const MAX_READERS_PER_ROOM = 1000;
// Lines a phone gets when it joins, and per page when it catches up.
export const JOIN_BACKFILL_LINES = 200;
export const PAGE_LINES = 100;
// Wrong codes one address may type in 10 minutes. A hall shares one
// address, so this is high; a right code never counts.
export const WRONG_CODES_PER_ADDRESS = 120;
export const WRONG_CODES_WINDOW_MS = 10 * 60 * 1000;
// Join, heartbeat, backfill and question requests one address may make in
// a minute.
export const READER_CALLS_PER_ADDRESS = 2000;
export const READER_CALLS_WINDOW_MS = 60 * 1000;
// Reads of a room and its lines one address may make in a minute. While the
// live connection is down every phone polls every 2 seconds, so 200 phones
// on one hall network make about 6000 reads a minute. Vercel's CDN answers
// most of them, as phones that hold the same lines ask the same address.
export const READS_PER_ADDRESS = 12_000;
export const READS_WINDOW_MS = 60 * 1000;
// A phone that picks a language no phone read before gets this many of the
// latest earlier lines translated per request. The work is claimed for
// BACKFILL_CLAIM_S seconds. After claiming, the request may wait up to
// SUPABASE_TIMEOUT_MS each for the claim's answer, the reservation and the
// commit, and BATCH_TRANSLATE_TIMEOUT_MS for the translation: 49 seconds in
// all. The claim outlasts that, and Vercel stops the backfill route after
// its maxDuration of 60 seconds, so no request still works once its claim
// has run out.
export const BACKFILL_LINES = 40;
export const BACKFILL_CLAIM_S = 60;

// Requests one address may make with a host token in a minute. A wrong
// token is refused by the database, this only keeps the load bounded.
export const HOST_CALLS_PER_ADDRESS = 600;
export const HOST_CALLS_WINDOW_MS = 60 * 1000;

// Lines.
export const MAX_LINE_CHARS = 1000;
export const MAX_LINES_PER_REQUEST = 5;
export const MAX_LINES_PER_ROOM = 4000;
export const MAX_SEQ = 99_999;
// Pace of broadcasts. Every broadcast reaches every phone, and the free
// Supabase plan allows 100 messages a second for the whole project. So a
// room sends at most one broadcast per MIN_GAP_MS, and waits longer when the
// phones of every open room, plus 2 for each room sending (its big screen
// and the broadcast itself), would pass TARGET_DELIVERIES_PER_S.
export const MIN_GAP_MS = 400;
export const TARGET_DELIVERIES_PER_S = 80;

// Clip playback: lines the host may prepare ahead in one request.
export const MAX_PREPARE_LINES = 200;
export const PREPARE_BATCH_LINES = 20;

// Questions.
export const MAX_QUESTION_CHARS = 200;
export const QUESTIONS_PER_READER = 3;
export const QUESTIONS_PER_ROOM = 200;

// Request bodies.
export const MAX_BODY_BYTES = 64 * 1024;

// Translation spending, in US dollars. The server stops translating a room
// at its cap and all rooms at the day cap. Both can be set with
// RAWI_MAJLIS_ROOM_CAP_USD and RAWI_MAJLIS_DAY_CAP_USD. The day cap is kept
// low, so a small monthly limit on the OpenAI key outlasts several busy days.
export const DEFAULT_ROOM_CAP_USD = 0.5;
export const DEFAULT_DAY_CAP_USD = 0.75;

// How long one translation call may take. A live line waits for it, so the
// limit is short; the line is sent in Arabic alone when it passes.
export const LINE_TRANSLATE_TIMEOUT_MS = 8_000;
export const BATCH_TRANSLATE_TIMEOUT_MS = 25_000;
// How long one call to Supabase may take.
export const SUPABASE_TIMEOUT_MS = 8_000;

// Checked in OpenAI's model list on 11 December 2026, the same model as the
// clip page's translations.
export const DEFAULT_MAJLIS_MODEL = "gpt-6-luna";
