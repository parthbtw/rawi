# The Rawi mark

**One stitch of a woven thread: silence is a flat line, and a voice opens
the diamond.**

The mark is a long horizontal thread with one diamond on it. When nobody
speaks, the diamond folds into the thread and the mark is a flat line. When
someone speaks, it opens until its sides stand at 45 degrees. The same
drawing is the logo, the live voice meter and the loading state.

## Construction

Everything is measured in stroke widths. The stroke is 1.

| | Full mark | Small mark |
| --- | --- | --- |
| Width | 18 | 11 |
| Diamond width | 8 | 6 |
| Height when open | 9.614 (8 + √2 + 0.2) | 7.614 (6 + √2 + 0.2) |
| Height over width | 0.5341 | 0.6922 |
| Used when drawn | 32 px wide or more | narrower than 32 px |

- One weight, square ends, mitred corners, one flat colour.
- One long horizontal; the diamond's sides are diagonals at 45 degrees.
- The small mark keeps the same drawing with a shorter thread and a smaller
  diamond, so its strokes stay thick enough to read at 14 px.

The open mark as two SVG paths, drawn with `stroke-width="1"`,
`stroke-linecap="butt"`, `stroke-linejoin="miter"` and
`stroke-miterlimit="8"`, in the view box `0 -h/2 width h`:

| | Upper path | Lower path |
| --- | --- | --- |
| Full | `M0 0H5L9 -4L13 0H18` | `M4.5 0H5L9 4L13 0H13.5` |
| Small | `M0 0H2.5L5.5 -3L8.5 0H11` | `M2 0H2.5L5.5 3L8.5 0H9` |

`markPaths(shape, angle)` in `apps/web/design/mark.ts` gives the paths at
any angle from 0 (flat) to 45 (open). In the app, the `Mark` component
draws the same geometry with bars that turn about the diamond's outer
corners. Each side stretches by `1 / cos(angle) + tan(angle) / (2 x half
diamond)`, so the sides always meet in a sharp point while the mark folds.

## Sizes

| Where | Width | Shape | Stroke |
| --- | --- | --- | --- |
| Welcome | 148 px (38% of a 390 pt screen) | full | 8.2 px |
| Tall Voice card | 150 px | full | 8.3 px |
| Floating pill and recorder | 22 px | small | 2 px |
| Small Voice card | 14 px | small | 1.3 px |
| Favicon, 32 px | 84% of the icon | small | 2.4 px |
| Favicon, 16 px | 94% of the icon | small | 1.4 px |
| App icon | 62% of the icon | full | |
| Maskable app icon | 50% of the icon, inside the safe circle | full | |
| Apple icon | 60% of the icon | full | |
| Stage ground | wider than the screen | full | its strokes become the wide bands |

Never draw the mark narrower than 14 px.

Clear space: leave at least half the diamond's width on every side, which is
4 stroke widths for the full mark and 3 for the small one.

## Colour

- Black `#000000` on pale grounds: the top of Welcome, the pale end of Home,
  white sheets.
- White `#FFFFFF` on dark grounds: the tall Voice card, black, the app icon.
- On the stage ground the mark becomes the background bands, in
  `groundBand` (`#DFEBF5`) at 42% opacity.

The mark is one flat colour. Never fill it with a gradient, outline it, give
it a shadow or a glow, or draw it in two colours.

## Do not

- Do not rotate, slant, stretch or squash it.
- Do not change the angle of the diamond except through the motion below.
- Do not add a second diamond, round the ends or change the stroke weight.
- Do not put words inside it or lock it to a slogan.
- Do not place it on a photo or a busy pattern.

## Files

Written by `pnpm design:icons` from `mark.ts` and `tokens.ts`. Do not edit
them by hand.

| File | What it is |
| --- | --- |
| `docs/design/logo/rawi-mark.svg` | Full mark, open, black |
| `docs/design/logo/rawi-mark-white.svg` | Full mark, open, white |
| `docs/design/logo/rawi-mark-small.svg` | Small mark, open, black |
| `docs/design/logo/rawi-mark-small-white.svg` | Small mark, open, white |
| `docs/design/logo/rawi-mark-folded.svg` | Full mark, folded flat (silence) |
| `docs/design/logo/rawi-app-icon.svg` | App icon: the white mark on the icon gradient |
| `docs/design/logo/rawi-app-icon-maskable.svg` | Maskable app icon: the mark inside the safe circle, no corners |
| `docs/design/logo/rawi-ground.svg` | The ground pattern at 1920 by 1080 |
| `apps/web/app/icon.svg` | The favicon as SVG (small mark, 32 px grid) |
| `apps/web/app/favicon.ico` | The favicon at 16, 32 and 48 px |
| `apps/web/app/apple-icon.png` | Apple touch icon, 180 by 180 |
| `apps/web/public/icons/icon-192.png`, `icon-512.png` | Manifest icons, purpose "any" |
| `apps/web/public/icons/icon-maskable-512.png` | Manifest icon, purpose "maskable" |

The icon gradient runs top to bottom: `#1D68A2`, `#014687` at 35%,
`#010038` at 75%, `#000000`. The manifest's theme and background colours
are black.

## The ground pattern

The stage and presentation ground is the mark blown up until its strokes
become wide bands. The gradient runs at 135 degrees from `#0372C9` to
`#93A2D0`. The bands are the full mark scaled to cover the screen, centred,
in `#DFEBF5` at 42% opacity, drawn as one group so the bands do not darken
where they meet. Thin white grid lines at 18% opacity sit on top, every 48 px.

## Motion

The mark moves only by changing the angle of the diamond, its scale and its
opacity. Every number is a token in `apps/web/design/tokens.ts`.

| State | What happens | Numbers |
| --- | --- | --- |
| Open (arriving) | The diamond opens from flat while the mark grows and fades in. | Angle 0 to 45 degrees over 720 ms, `cubic-bezier(0.16, 1, 0.3, 1)`. Scale 0.86 to 1 on the same curve. Opacity 0 to 1 over 250 ms, linear. |
| Fold (leaving) | The diamond folds flat while the mark shrinks and fades. | Angle 45 to 0 degrees over 320 ms, `cubic-bezier(0.5, 0, 0.75, 0)`. Scale 1 to 0.92. Opacity 1, then 0.5 at 75% of the time, then 0. |
| Loading | The diamond opens and folds slowly, for as long as something loads. Rawi has no spinners. | Angle 6 to 45 to 6 degrees, one cycle every 1600 ms, `cubic-bezier(0.45, 0, 0.55, 1)`, repeating. |
| Voice meter | The diamond follows the speaker's loudness. | Loudness in dBFS is `20 x log10(RMS)`. -55 dBFS or quieter keeps it flat; -12 dBFS or louder opens it fully; in between the angle grows in a straight line. The angle follows a louder voice with a time constant of 50 ms and falls back with 250 ms. |
| Folded | Silence, and the empty state. | Angle 0. |

The angle is a registered CSS property (`--mark-theta`, an `<angle>`), so
browsers animate it smoothly. It needs `@property` support: Safari and iOS
16.4, Chrome 85, Firefox 128.

### Reduced motion

The content stays, the travel goes. With reduced motion the mark stays open
at 45 degrees:

- Arriving: a 250 ms fade in.
- Leaving: a 320 ms fade out.
- Loading: an opacity pulse from 1 to 0.45 and back every 1600 ms.
- Voice meter: the voice shows as opacity, from 0.35 when silent to 1 when
  loud, instead of the angle.
