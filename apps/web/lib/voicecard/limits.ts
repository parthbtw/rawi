// Limits of Voice cards. The routes are public, so every number here caps
// what one request, one visitor or one day can store or cost.

// Where cards live in Supabase (docs/contract.md section 2.5).
export const CARDS_TABLE = "voice_cards";
export const CARDS_BUCKET = "voice-cards";
// When each card was made, kept for a day for the daily cap below.
export const CARD_CREATIONS_TABLE = "voice_card_creations";

// The recording: mono 16 bit WAV at 16 kHz, at most 60 seconds. The half
// second on top allows for the recorder stopping a little late.
export const CARD_SAMPLE_RATE = 16000;
export const MAX_RECORDING_SECONDS = 60;
// The lengths a person can choose before recording; the longest is the cap.
export const RECORDING_LENGTHS = [15, 30, MAX_RECORDING_SECONDS] as const;
export const MAX_AUDIO_SECONDS = 60.5;
export const MIN_AUDIO_SECONDS = 1;
// The bucket refuses anything larger (2 MiB holds 65 seconds).
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

// What the card form may send.
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_LINES = 60;
export const MAX_LINE_CHARS = 500;
export const MAX_TOTAL_CHARS = 6000;
export const MAX_NAME_CHARS = 60;
export const MAX_PLACE_CHARS = 80;
// What a stall sells or makes, in a few words (the column offer).
export const MAX_OFFER_CHARS = 80;
export const MAX_MODEL_ID_CHARS = 200;

// New cards from one address (by IP). A hall shares one address, so this is
// generous; the daily and total caps below are the real limits.
export const CREATE_LIMIT_PER_ADDRESS = 20;
export const CREATE_WINDOW_MS = 10 * 60 * 1000;

// Everyone together. 400 cards of at most 2 MiB fit in the 1 GB of the
// Supabase free plan with room to spare. The voice_cards table checks these
// two itself when a card is added (see the cards migration), and
// tests/voicecard/migration.test.ts checks that the numbers agree. A deleted
// card still counts toward its day, so deleting cards cannot make room for
// more than 200 new cards a day.
export const MAX_CARDS_PER_DAY = 200;
export const MAX_CARDS_STORED = 400;

// Signed upload URLs work for 2 hours. Supabase fixes that time.
export const UPLOAD_LINK_MS = 2 * 60 * 60 * 1000;

// A card that is still uploading after 3 hours is removed, with any audio.
export const STALE_UPLOAD_MS = 3 * 60 * 60 * 1000;
export const STALE_BATCH = 20;

// A deleted card leaves an empty WAV where its recording was, so its upload
// link cannot store a file with no card. A file with no card is removed
// once its upload link has stopped working: 2 hours, plus 10 minutes for
// clocks that disagree. The check runs at most every 10 minutes on one
// server, when someone makes a card, and looks at the oldest 1000 files.
export const ORPHAN_AUDIO_AGE_MS = UPLOAD_LINK_MS + 10 * 60 * 1000;
export const ORPHAN_SWEEP_EVERY_MS = 10 * 60 * 1000;
export const ORPHAN_LIST_LIMIT = 1000;

// How long a signed link to card audio works.
export const AUDIO_LINK_SECONDS = 60 * 60;

// How long one call to Supabase may take.
export const SUPABASE_TIMEOUT_MS = 10_000;
export const SUPABASE_DOWNLOAD_TIMEOUT_MS = 20_000;
