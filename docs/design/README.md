# Rawi design system

This folder is the source of Rawi's look. Every screen follows it exactly.
When a screen needs something the system does not have, the design thread
adds it here and to the shared components first, and the screen uses it
after that.

## Where things live

| Path | What it is |
| --- | --- |
| `apps/web/design/tokens.ts` | Every colour, gradient, grain, type style, space, size, radius, shadow, layer and motion value. The single source. |
| `apps/web/app/design-tokens.css` | The tokens as CSS custom properties. Generated, never edited by hand. |
| `docs/design/tokens.json` | The tokens as JSON, for tools and the design system artifact. Generated. |
| `apps/web/design/mark.ts` | Geometry of the logo. |
| `apps/web/design/icons.ts` and `write-icons.mjs` | Draw the favicon, the app icons and the logo files from the mark and the tokens. |
| `apps/web/app/fonts` | The two typefaces, self hosted, with their licence texts. |
| `apps/web/components/ui` | The shared components. Only the design thread changes them. |
| `apps/web/i18n` | All interface text in English and Arabic, and the language switch. |
| `apps/web/app/gallery` | Every component in every state, in both languages. Nothing in the app links to it, and search engines are asked not to list it. Open `/gallery` by hand. `/gallery/welcome` and `/gallery/home` show the Welcome and Home specimens. |
| `docs/design/logo` | The logo files and the ground pattern as SVG. |
| [logo.md](logo.md) | The logo: meaning, construction, sizes, colours, files and motion. |
| [motion.md](motion.md) | The shared motion and how each moving part uses it. |
| [components.md](components.md) | Each shared component, its states and its rules. |
| [language.md](language.md) | English and Arabic text, mirroring, digits and the English-only pages. |

## Commands

Run these from the repo root (or from `apps/web`).

```bash
pnpm design:build   # tokens.ts to app/design-tokens.css and docs/design/tokens.json
pnpm design:icons   # mark.ts and tokens.ts to the favicon, app icons and logo files
pnpm test           # includes checks that the generated files match their source
```

After changing `tokens.ts`, run `pnpm design:build`. After changing the
mark or the colours it uses, run `pnpm design:icons` as well. The tests fail
if a generated file is out of date.

## The brand on one page

- **Name.** Rawi (راوي), the storyteller.
- **Mark.** One stitch of a woven thread: silence is a flat line, and a
  voice opens the diamond. See [logo.md](logo.md).
- **Colour.** Black and white for text and controls. Deep blues for the
  Voice card, the app icon and the top of Home. On Welcome, pale cyan with
  light streaks, then a violet fold around the headline with a sharp edge
  under it, then navy into black. A blue to lilac ground for the stage. The
  mark is always one flat colour: black on pale grounds, white on dark ones.
- **Type.** Albert Sans for Latin letters and numbers, Readex Pro for
  Arabic. Both are under the SIL Open Font License 1.1 and are served from
  the app itself, so they work offline.
- **Shape.** Pills for buttons, fields and the floating pill. 20 px corners
  on the tall Voice card, 15 px on the top of a sheet. Square ends on the
  mark and on icon strokes.
- **Texture.** A fine film grain on every gradient, strongest on the
  Welcome fold, where its specks are both darker and lighter. A very fine
  grid of dark hairlines through the Welcome fold, 6.7 points apart (20
  pixels on a 3x phone). Wider light grid lines on the stage ground.
- **Pattern.** The woven pattern on Voice cards is inspired by Al Sadu
  weaving. It is never called real Sadu.
- **Voice.** Short, plain sentences. Never invent people, quotes, listener
  counts or statistics. Examples are labelled as examples. Example cards
  made from the synthetic heritage clips say "Example, computer voice".
  Mixat playback clips are always labelled as chosen examples where general
  models go wrong, not typical accuracy.

## Rules for every screen

1. Use tokens through their CSS variables. No colour, size or timing is
   typed into a component. Script that animates reads `@/design/tokens`
   with `num()`, never the built CSS, which may rewrite units (`700ms`
   becomes `.7s`).
2. Use the shared components. If one is missing or needs a change, ask the
   design thread through the coordinator.
3. Text contrast is at least 4.5:1, also on gradients, and focus rings are
   at least 3:1. `apps/web/tests/design/tokens.test.ts` checks every pair the
   components use.
4. Touch targets are at least 44 by 44 points.
5. Every control has a label, works with a keyboard and shows its focus.
6. Every screen has designed loading, empty, error and offline states, made
   from the States components. Rawi has no spinners: the mark breathes.
7. Arabic screens are mirrored, right to left. Numbers use Western digits in
   both languages.
8. Motion follows [motion.md](motion.md): transform and opacity, at most one
   canvas per screen, 60 frames a second, and with reduced motion the content
   stays and the travel goes.
9. No sound plays by itself.
10. Build for iPhone Safari first, then check Android Chrome at 360 points
    wide, a laptop, and the stage at 1920 by 1080.
11. Home links only to finished screens.
12. Keep text and controls clear of the notch and the home indicator. Use
    `--space-page-margin` for the left and right margin: it is 18 px, and it
    grows to the safe area when a phone is on its side. Use `--safe-top` and
    `--safe-bottom` for anything fixed to the top or bottom edge. The margin
    is a `max()` expression, so code that needs it as a number reads the
    laid-out padding of an element that uses it (`getComputedStyle(el)
    .paddingInlineStart`); `parseFloat` of the variable itself gives `NaN`.
13. Phones are designed upright. On a screen shorter than 500 px, such as a
    phone on its side, a screen stays readable and usable: a mark meter
    shrinks to `--size-mark-short` (64 px), and nothing that matters may be
    covered by a sheet.

## Known limits

- The Arabic interface text has not been checked by a native reader yet.
  `reviewedByNativeReader` in `apps/web/i18n/strings.ar.ts` stays `false`
  until it has.
- Readex Pro has the letters of standard Arabic but not پ چ ژ گ ڤ and not the
  extra letters of Urdu. If a caption contains one, the phone draws that
  letter with its own Arabic font. Urdu lines use their own font stack.
- The gallery is a working page for checking components, not a finished
  screen.
