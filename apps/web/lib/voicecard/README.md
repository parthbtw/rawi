# Voice cards

A storyteller or a stall owner records up to 60 seconds, checks the
captions, fixes a wrong word, adds a name, a place and, if they want, a
WhatsApp number, agrees to the consent text and publishes a card. The card
page plays their voice, shows the captions, the heritage words and the
woven pattern of the recording, and can open WhatsApp with a message ready.

The database table and the bucket are in `docs/contract.md` sections 2.5
and 2.6. The migrations are `supabase/migrations/20261214010000_cards_voice_cards.sql`
and, for stall cards, `supabase/migrations/20261217220000_cards_stall.sql`.

## Stall cards

A stall card is a Voice card made for a family business or a stall. The
request says `"kind": "stall"`, `speaker_name` is the business or stall
name and `offer` says what it sells or makes (1 to 80 characters). The owner
agrees to the stall consent text, version `stall-1` in `consent.ts`, which
keeps every point of the person card's text. Everything else is the same as
a person card: the routes, the caps, the English lines, the audio and the
private delete link. A request that names no kind is a person card, and a
person card never has an offer.

On screen, the maker's first choice is "A card about me" (chosen until the
person picks the other) or "A card for my business or stall", before
recording. A recording handed over from Listen or the Home pill skips the
choice and keeps the kind already chosen, which starts as a card about the
person. The stall's About step asks for the business name, what it sells
and the place, with the WhatsApp number suggested. The card page is the
same as a Voice card's, with the small label "Stall" and what it sells under
the business name. Print gives a stall card a poster
(`app/cards/print/StallPoster.tsx`): one upright A4 sheet, 180 by 250 mm so
it fits wider margins and US Letter too, black on white, with the business
name, what it sells, the place, the QR code to the card with no language in
it, "Scan to hear us in your language" in English and Arabic, and the Rawi
mark.

## How a card is made

1. The card recorder captions the recording in the browser with the speech
   service, before anything is stored. Card routes never call the speech
   service, and reading a card never wakes the model.
2. The person agrees to the consent text. Only then does the browser call
   `POST /api/cards`. The server checks the request, stores the row with
   status `uploading` and answers with a signed upload URL and the owner's
   private token.
3. The browser sends the WAV file (mono, 16 bit, 16000 samples per second)
   straight to Supabase Storage with one `PUT`. A Vercel function takes at
   most 4.5 MB in a request, so the audio never goes through our server on
   the way in.
4. The browser calls `POST /api/cards/{id}/publish` with the token. The
   server reads the file back, checks it, weaves the pattern from it and
   makes the card public in Arabic. The request that made it public then
   adds the English lines when OpenAI is set up, so a card pressed twice or
   retried is translated once.
5. The owner keeps the private delete link `/card/{id}/delete#{token}`.
   The token is after the `#`, which browsers never send to a server.
   Deleting removes the recording and the row, and leaves an empty WAV
   (44 bytes) at the recording's path so the card's upload link, which can
   work for 2 hours, cannot store a file with no card.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `POST /api/cards` | the card recorder | Body: `CreateCardRequest` in `types.ts`. Answers 201 with `CreateCardResponse`. |
| `POST /api/cards/{id}/publish` | the owner, `Authorization: Bearer <token>` | Answers 200 with the public card. Publishing again answers the same card. |
| `GET /api/cards/{id}` | anyone | The public card (`PublicCard`), or 404 until it is published. |
| `GET /api/cards/{id}/audio` | anyone | 302 to a signed link that works for an hour. |
| `DELETE /api/cards/{id}` | the owner, `Authorization: Bearer <token>` | Deletes the recording, then the row. Answers 204. |

Errors are `{ "error": { "code", "message" } }` with the codes in
`types.ts`. A wrong token answers 404, the same as a card that does not
exist. Calls from pages on other sites are refused with 403.

Example cards (`examples.json`) are built in: ids start with `example-`,
the card says "example, computer voice", and the captions are saved
captions with the model and the date that wrote them. They work without
Supabase.

## Limits

All numbers are in `limits.ts`: 60 seconds of audio (2 MiB), 60 lines,
6000 characters, 20 new cards per address in 10 minutes, 200 a day and
400 stored. The table checks the last two itself when a card is added,
under a lock, so cards that arrive together cannot pass them, and a test
checks that the migration and `limits.ts` agree. The daily cap counts the
times kept in `voice_card_creations` (only the time, for a day), so
deleting cards does not make room for more than 200 new cards a day. Cards still uploading
after 3 hours are removed with their audio the next time someone makes a
card: the row first, so a card published at that moment keeps its
recording. Files with no card (the empty WAV a deleted card leaves) are
removed once their upload link has stopped working, at most every 10
minutes, also when someone makes a card.

## Settings

| Variable | Where | What |
| --- | --- | --- |
| `SUPABASE_URL` | server | The project URL. |
| `SUPABASE_SECRET_KEY` | server, Vercel Production only | The secret key. Without it the card routes answer 503 and only the example cards work, as on previews. |
| `OPENAI_API_KEY` | server, optional | English lines at publishing. Without it a card is published in Arabic only. |
| `NEXT_PUBLIC_SAMPLES_BASE_URL` | browser and server | Where the example cards' audio is. |

## The woven pattern

`pattern.ts` follows Parth's recipe: cut the silence at both ends, split the
rest into 60 columns, smooth the loudness of each column with its
neighbours, keep peaks at least 6 columns apart and above 12 percent of the
loudest, give each peak a height from 2 to 8, and make every column as high
as the tallest peak minus its distance to it. That draws diamonds, mirrored
up and down, in nested rings of the design's blues, navy, black and white,
with a border of small dashes. It is inspired by Al Sadu weaving and is not
real Sadu. Only exact arithmetic is used, so the same recording gives the
same pattern on every device, and `PatternBuilder` can weave it live while
the person speaks.

## Tests

- `apps/web/tests/voicecard/*.test.ts` run in CI with stand-ins for
  Supabase and OpenAI, and check that nothing reaches the network.
- `tests/voicecard/local-stack.test.ts` runs the whole flow, including the
  browser upload, against Supabase's own Postgres, PostgREST and Storage
  images (versions in `docs/research.md`) running locally in Docker with
  every migration applied. CI skips it. It runs when
  `RAWI_SUPABASE_TEST_URL` (a local address only) and
  `RAWI_SUPABASE_TEST_SECRET_KEY` are set:

  ```bash
  cd apps/web && pnpm exec vitest run tests/voicecard/local-stack.test.ts
  ```

- `supabase/tests/cards_voice_cards.test.sql` holds the pgTAP checks of the
  migration: consent, row level security with no policies, no grants to
  `anon` or `authenticated`, the private bucket and its limits, and the caps
  on new cards. `supabase/tests/cards_stall.test.sql` checks the stall
  columns: the default kind, a stall card needs an offer and a person card
  has none, and the public roles still reach nothing. Run them as
  the `postgres` role on a local database with every migration applied,
  for example with `supabase test db`, or with psql:

  ```bash
  psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -q -t -A -f supabase/tests/cards_voice_cards.test.sql
  ```

  Every line of the output must start with `ok`.

## Not built yet

The screens: record, review and fix, consent, publish, the card page with
the flip to a QR code, the private delete page and the A4 print page. They
use the design thread's components.
