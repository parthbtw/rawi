# Motion

Rawi moves to show that it is listening, to show where things come from and
go to, and to confirm a touch. Motion never hides content and never plays
sound.

## Rules

1. **One shared set.** Every duration, curve, distance and scale is a token
   in `apps/web/design/tokens.ts`, used as a CSS variable
   (`--duration-*`, `--ease-*`, `--distance-*`, `--scale-*`). Script reads
   the same tokens with `num()` from `@/design/tokens`.
2. **Cheap properties.** Animate `transform` and `opacity`. Blur is used
   only on single caption words and on Welcome text for a fraction of a
   second. At most one canvas per screen.
3. **60 frames a second** on a recent iPhone. Nothing waits for a layout to
   animate; sheets and cards follow the finger with transforms only.
4. **Reduced motion: the content stays, the travel goes.** With
   `prefers-reduced-motion: reduce`, things fade instead of moving, growing,
   turning or blurring. Colour and opacity changes stay, so every state is
   still visible.
5. **No sound plays by itself.**
6. **iPhone Safari first.** Each effect has a fallback where Safari or an
   older phone lacks a feature: view transitions fall back to a plain page
   change, ResizeObserver to window resizes.

## Tokens

### Curves

| Token | Value | Use |
| --- | --- | --- |
| `standard` | `cubic-bezier(0.2, 0, 0, 1)` | General state changes |
| `enter` | `cubic-bezier(0.19, 0.53, 0.41, 0.89)` | Welcome text and buttons rising with a soft stop |
| `rise` | `cubic-bezier(0, 0.4, 0, 1)` | Rows arriving: fast, then slow |
| `riseLate` | `cubic-bezier(0.09, 0.01, 0, 1)` | Later rows, which start slower |
| `leave` | `cubic-bezier(0.5, 0, 0.75, 0)` | Things that leave: they speed up |
| `sheet` | `cubic-bezier(0.32, 0.13, 0.12, 1.08)` | Sheets and the carousel: slow, fast, slow, with a slight settle |
| `markOpen` | `cubic-bezier(0.16, 1, 0.3, 1)` | The mark opening |
| `roll` | `cubic-bezier(0.2, 0.7, 0.1, 1)` | Digits rolling into place |
| `breathe` | `cubic-bezier(0.45, 0, 0.55, 1)` | Loading, waiting and the living gradient |
| `press` | `cubic-bezier(0.3, 0, 0.2, 1)` | Press and release |
| `fly` | `cubic-bezier(0.45, 0, 0.2, 1)` | A heritage word flying to the passport |

### Durations (ms)

| Token | Value | Token | Value |
| --- | --- | --- | --- |
| `press` | 80 | `roll` | 430 |
| `quick` | 160 | `cardFlip` | 600 |
| `keyPop` | 160 | `enter` | 620 |
| `captionWord` | 180 | `rows` | 650 |
| `swap` | 240 | `heritageFly` | 700 |
| `markFade` | 250 | `qrDraw` | 700 |
| `tapRing` | 300 | `markOpen` | 720 |
| `leave` | 320 | `rollLong` | 830 |
| `shake` | 400 | `sheet` | 850 |
| `morph` | 500 | `caretBlink` | 1060 |
| `stagger` | 45 | `breathe` | 1600 |
| `captionWordGap` | 60 | `drift` | 24000 |

### Distances, scales and opacities

| Token | Value | Use |
| --- | --- | --- |
| `enterRise` | 60 px | Welcome text and buttons rise this far |
| `leaveDrop` | 30 px | Welcome text drops this far as it leaves |
| `rowsRise` | 80 px | Rows start this far below |
| `pageSink` | 17 px | The page behind a sheet sinks this far |
| `cardTravel` | 230 px | Carousel travel per card |
| `cardTilt` | 5 degrees | Tilt of the cards beside the centre card |
| `enterBlur` | 8 px | Blur of Welcome text before it settles |
| `captionBlur` | 6 px | Blur of a caption word before it settles |
| `ringStart`, `ringPress`, `ringEnd` | 24, 14, 36 px | Tap ring radius as the finger lands, while pressed, as it fades |
| `shake` | 8 px | Sideways travel of a wrong code |
| `markFrom`, `markLeave` | 0.86, 0.92 | Scale of the mark as it opens, as it leaves |
| `press` (scale) | 0.97 | Controls while pressed |
| `keyPop` (scale) | 1.18 | A typed digit pops from this |
| `pageDim` | 0.55 | Opacity of the page behind a sheet |

## What moves, and how

| Moving part | Component | What happens | With reduced motion |
| --- | --- | --- | --- |
| Living gradient | `Backdrop alive` | The gradient drifts slowly (one sweep every 24 s). `setLoudness(rms)` brightens a glow with the speaker's voice. | No drift; the glow still follows the voice. |
| The mark | `Mark` | Opens, folds, breathes while loading and follows the voice. Numbers in [logo.md](logo.md). | Stays open; fades and opacity only. |
| Live captions | `CaptionLine`, `CaptionList` | A line grows phrase by phrase. Each new word arrives blurred (6 px) and sharpens over 180 ms, 60 ms after the word before. A final line never moves or reflows, and a pending translation keeps its lines' space. The list follows new lines until the reader scrolls up. | Words appear without blur; the list jumps instead of gliding. |
| Heritage words | `CaptionLine freshMarks`, `flyTo` | A word heard for the first time lights up, then a copy lifts off and flies on a short arc to the passport icon in 700 ms (`fly` curve), and the counter rolls. | The word still lights up; there is no flight, and the counter changes. |
| Numbers | `RollingNumber` | Each digit rolls to its new value in 430 ms (830 ms for the big number under a card) with the `roll` curve. | The number changes in place. |
| Sheets | `DragSheet`, `SheetHost` | A sheet rises in 850 ms (`sheet` curve), follows the finger, closes when pulled down past 28% of its height or flicked faster than 0.6 px per ms, otherwise snaps back. Pulled past its top it stretches with resistance. The page behind sinks 17 px, scales to 0.985 and dims to 0.55. A second sheet can open on top. | Sheets fade in and out over 160 ms; the page dims but does not sink. |
| Card carousel | `CardCarousel`, `Pager` | The row of cards follows the finger and snaps to the nearest card with the `sheet` curve. The centre card stands straight, the cards beside it tilt 5 degrees. The active pager dot grows into a 24 px pill and the other dots step aside. | No tilt or travel: the cards change with a short fade. |
| Tall Voice card | `TallCard` | Tilts with the finger (up to 8 degrees sideways, 6 up and down) and a soft light follows it. Flips to its QR code in 600 ms. | No tilt or turn: the two faces crossfade, and the light still follows the finger. |
| Woven pattern | `lib/voicecard` (Voice card thread) | Drawn by the Voice card thread with the card colours. | |
| Recorder in the pill | `FloatingPill recording` | The mark slides to the start of the pill and listens, the time rolls in, a stop button appears (620 ms, `rise` curve, 80 and 140 ms after the mark). | Parts fade in without sliding. |
| Live pill | `LivePill` | Drops in from 12 px above during a Majlis, with the mark as voice meter and the phone count rolling. | Fades in. |
| Stage | `StageLights`, `LanguageBadge` | Each phone in the room is a light that grows in from 0.2; each reading language is a badge that rises in. | Lights and badges fade in. |
| Language change | `Segmented`, `SwapText` | The underline slides to the chosen language in 240 ms and each line swaps in place: the old text fades out 6 px upward and the new one rises in from 6 px below. | Text swaps with a fade. |
| Keypad and code | `Keypad`, `CodeField` | Keys go down to 0.97 for 80 ms. A typed digit pops from 1.18 in 160 ms. The caret blinks once every 1060 ms. While checking, the digits breathe. A wrong code shakes 8 px for 400 ms and turns red. A right code turns the slots black. | No pop or shake; the colours still change. |
| Shared elements | `Morph` | A small card grows into the tall card, a story row opens into its player: one element moves between screens in 500 ms with a light blur at the middle. Uses React's `ViewTransition`; browsers without view transitions change the page at once. | Only a short crossfade. |
| Touch | `TapRing` | A ring appears under the finger at 24 px, holds at 14 px while pressed, and grows to 36 px as it fades over 300 ms. | No ring. |
| Rows | `ListRow`, `InfoRows` | Rows rise 80 px into place one after another, 45 ms apart, in 650 ms (`rise`, later rows `riseLate`). The delay stops growing at the eighth row. | Rows fade in together. |
| Search | `SearchField`, `SearchRow` | The field grows out of its pill when focused, and the actions beside it step aside. | The field fades in place instead of growing. |
| Publishing a card | `Mark state="enter"`, `QrCode draw` | The mark opens fully, and the new QR code draws itself from one corner to the other: each square fades in over 240 ms, starting up to 700 ms later the further it is from the corner. | The mark is open and the code fades in. |
| Welcome | `Backdrop`, `Mark` | Text rises 60 px and sharpens from an 8 px blur in 620 ms (`enter` curve) while the mark opens; the buttons follow 100 ms later. The gallery specimen shows the arrival. For leaving, use the mark's `leave` state and drop the text 30 px (`leaveDrop`) as it fades over 320 ms (`leave` curve). | Everything fades. |

## Checking motion

- Open `/gallery` and switch on the reduced motion setting of the phone or
  the browser: every specimen must still show every state.
- On iPhone Safari, scroll the gallery and open a sheet while a caption
  specimen runs. Nothing may stutter.
