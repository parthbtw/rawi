# Shared components

All shared components live in `apps/web/components/ui` and are exported from
`@/components/ui`. Every one of them is shown in every state, in English and
Arabic, on `/gallery`.

## Rules

- Only the design thread changes these files. Another thread that needs a
  change or a new component asks through the coordinator.
- Names and props do not change under other threads. New props are optional
  and keep the old behaviour when left out.
- Every text a component shows comes from its props or from
  `apps/web/i18n`. No component contains Arabic text of its own (a test
  checks this).
- Each component reads tokens through CSS variables and works right to left.

## States

Every interactive component has the states it can be in, drawn and tested:

| State | How it looks |
| --- | --- |
| Default | As in the design |
| Pressed | Scales to 0.97, or darkens (pressed colour tokens) |
| Selected | Black outline or fill, `aria-pressed`, `aria-selected` or `aria-checked` set |
| Disabled | 0.4 opacity or the disabled ink, no presses, `disabled` set |
| Loading | The mark breathes or a skeleton holds the place; `aria-busy` where it applies |
| Empty | `EmptyState`: the mark lies flat with one plain line and, if useful, one action |
| Error | `ErrorState` or a `Banner`: what happened in plain words and a way to try again, announced with `role="alert"` |
| Offline | `Banner tone="offline"`: saved captions still work |

## Catalogue

| Component | What it is | Notes |
| --- | --- | --- |
| `Mark` | The logo, live voice meter and loading state | States `open`, `folded`, `enter`, `leave`, `loading`, `meter`. A ref handle has `setLoudness(rms)` and `setAngle(degrees)`. Small shape below 32 px. See [logo.md](logo.md). |
| `Backdrop` | A screen's gradient ground with grain, grid and life | Gradients `welcome`, `homeTop` (Home and Listen), `card`, `sheetHeader`, `ground`. `alive` drifts; the ref handle's `setLoudness(rms)` brightens and swells it. `daylight` follows the time of day in Al Dhafra: `true` for the clock, a `Date` for one moment. The welcome gradient falls back to `welcomePlain` where a browser cannot read `calc()` in a gradient. On Welcome only, light streaks lie in the ground above the headline and drift with it, and the grain is the darker and lighter kind. `grid="dark"` draws the very fine grid through the fold and below it. |
| `Button` | Pill button or link | Variants `light`, `dark`, `textLight`, `textDark`; `icon`, `loading`, `block`. 48 px high. |
| `IconButton` | Round icon button or link | Always has a `label`. `plain` or `filled`, `onDark` or `onLight`. 44 px target. |
| `Icon` | Interface icons | 17 px, square stroke ends. `ICON_NAMES` lists them. Arrows that point somewhere turn round in Arabic. |
| `ActionTile`, `TileRow` | The square action tiles on Home | Pressed and disabled states. A tile is 100 px wide on phones up to 390 points wide and grows on wider ones up to 116 px (`--size-tile`), so the fourth tile always runs off the right edge. |
| `Tabs` | Home's tabs on black with rolling counts | Arrow keys, Home and End; the underline slides. |
| `Sheet`, `SectionHeader` | The white sheet with its grabber, and a section title with an action | |
| `DragSheet`, `SheetHost` | A sheet that rises over the page | Wrap the screen in `SheetHost`. Escape and the close button close it; focus goes back to the opener. A second sheet can open on top. The page behind follows the finger back while the sheet is pulled down. |
| `ListRow`, `ListGroup`, `ListRowSkeleton` | Rows with an icon tile, title, subtitle and a value | Rows arrive one after another. A long title takes up to two lines and ends with an ellipsis; the subtitle stays on one. `ListGroup note` carries what every row needs said, such as where examples come from. |
| `InfoRows`, `CopyButton` | Label and value rows, such as Card info | A missing value is loading; an empty one shows `emptyValue`. Values can be copied or be links. A row with `oneLine` keeps a long value, such as a link, on one line ending in an ellipsis, in its own direction; copy still gives all of it (pass the full link as `copy` and show it without `https://`). `flush` leaves out the side margins for rows inside a card that has its own padding. A row holds only its label (`dt`) and its value (`dd`): the copy button sits inside the value's `dd`, and the value's language and direction go on a box of its own, so the button's name is read in the page's language. |
| `SearchField`, `SearchRow` | The search pill | Grows across the row when the field itself has focus. Pressing an icon beside it leaves the icons in place. |
| `Segmented`, `SwapText` | The language switch and text that swaps in place | Arrow keys follow the reading direction. Every choice is at least 44 by 44 points, so a short name such as Urdu's still gives a full touch target; the underline follows the words. |
| `ChoiceGroup`, `Band` | Choices as outlined pills or cards, on the grey band | Radio group semantics. An optional `title` heads the choices (inside the band for cards, as title 2 at the page margin) and names the group when no `label` is given. |
| `MiniCard`, `MiniCardRow`, `AddButton` | Small Voice cards on Home and the round plus | Selected state. |
| `TallCard` | The tall Voice card | Tilts, catches light and flips to its back (the QR code). `badge` labels example cards. A name keeps its own direction inside the page's. |
| `CardCarousel`, `Pager` | Cards that drag and snap, with the pager | Arrow keys; the row itself takes focus, so they work even when the cards hold nothing to focus; says "1 of 3". `pager` puts the pager under the cards, moving with the finger; `pager={{ onAdd, addLabel }}` adds the plus. |
| `QrCode` | A QR code drawn from a matrix | `draw` makes it draw itself. The Voice card thread makes the matrix. |
| `RollingNumber`, `formatNumber` | Numbers that roll | `integer`, `time` (0:42) or `decimal`. Western digits in both languages. A big number on Home or the passport has a line of body text under it that says what it counts; the number's `label` reads both together, and the line itself is hidden from screen readers. |
| `CaptionLine`, `CaptionList`, `flyTo` | Live and saved captions | Words arrive blurred to sharp; final lines never move; heritage words are marks or buttons; `translationState` and `translationLines` keep the translation's space. `CaptionList` follows new lines and announces each final line once. |
| `FloatingPill` | Home, record and more, floating at the bottom | `recording` turns it into the recorder, with the mark as meter and a stop button. `recording.busy` covers a wait (the microphone opening, or the last captions after Stop): the mark folds and unfolds as the loading state, and Stop is dimmed and does nothing. Stop keeps focus through the wait (`aria-disabled`, not `disabled`). |
| `LivePill` | The live Majlis pill | The mark as meter and the number of phones. |
| `StageGround`, `StagePanel`, `StageLights`, `LanguageBadge` | The stage screen at 1920 by 1080 | One light per phone, one badge per reading language. |
| `Keypad`, `CodeField` | The room code keypad and field | Works with a hardware keyboard too. States `typing`, `checking`, `wrong` (shakes, `role="alert"`), `right`. |
| `Banner`, `EmptyState`, `ErrorState`, `LoadingState`, `Skeleton`, `Toast` | Loading, empty, error, offline and short messages | `Banner tone="waking"` shows the breathing mark while the speech model starts. |
| `Morph` | Shared element between two screens | Wraps React's `ViewTransition`; give both ends the same `name`, such as `card-<id>`. See [motion.md](motion.md) for when it runs. |
| `swapInPlace` | A change that crossfades instead of jumping | `swapInPlace(() => setReading(next))`. The app language switch uses it already. Runs the change at once where view transitions are missing. |
| `StampPress` | A passport stamp pressing in with a small turn | `play`, `angle` (resting angle in degrees), `delay`, `onPressed`. A new `key` presses it again. |
| `TapRing` | The ring under the finger | Mount once per screen tree. |

## Accessibility checklist for a new screen

1. One `main` landmark and a visible title.
2. Every control reachable with Tab, in reading order, with a visible focus
   ring.
3. Every icon button has a label; decorative marks are hidden from screen
   readers.
4. Text contrast 4.5:1 or more, also over gradients; 3:1 for focus rings.
5. Touch targets 44 by 44 points or more.
6. Live captions are announced once per final line, not word by word.
7. Check with reduced motion on and with Arabic as the app language.
