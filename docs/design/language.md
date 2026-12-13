# English and Arabic

Rawi's interface works in English and in Arabic, and the reader switches
between them in the app. A stall owner in Liwa can make a Voice card without
reading any English.

## Where the text lives

All interface text is in two files:

- `apps/web/i18n/strings.en.ts`: English, and the shape every language must
  follow.
- `apps/web/i18n/strings.ar.ts`: Arabic, in simple standard Arabic.

**The Arabic has not been checked by a native reader yet.** The file says so
at the top and exports `reviewedByNativeReader = false`. Change it to `true`
only after a native reader has checked every line.

Components never contain Arabic text of their own, and screens take their
text from these files. Captions, heritage terms and names typed by people are
content, not interface text, and do not belong here.

## Using it

```tsx
import { useLanguage } from "@/i18n/LanguageProvider";

const { lang, dir, t, setLang, plural, number } = useLanguage();
t.voiceCard.recordAgain;                 // the string in the current language
plural(t.passport.counterLabel, 12);     // picks the plural form and fills in {n}
number(1234);                            // "1,234" in both languages
```

- **Plurals** use `Intl.PluralRules`. English has `one` and `other`; Arabic
  has `zero`, `one`, `two`, `few`, `many` and `other`. Write every form.
- **Placeholders** such as `{n}` must appear in both languages. A test checks
  this.
- **Digits** are Western (0 to 9) in both languages, as used across the UAE.
  Arabic strings never contain Arabic-Indic digits (a test checks this).
- **No dashes.** Strings never contain em dashes or en dashes (a test checks
  this).

## Adding a string

1. Add the key to the right group in `strings.en.ts`.
2. Add the same key to `strings.ar.ts`. Type checking fails until you do.
3. Keep the Arabic short and in simple standard Arabic, and leave the file's
   "not yet checked" note in place.
4. Run `pnpm test` in `apps/web`: the string tests check that both files have
   the same keys, the same placeholders and no dashes.

Other threads send new strings to the design thread, which adds them to both
files.

## Which language a reader gets

1. A language the reader chose before, stored on the phone as `rawi.lang`.
2. Otherwise Arabic when the phone's language is Arabic, and English for
   every other language.

A small script in the page head sets `lang` and `dir` before the first
paint, so an Arabic reader never sees English flash first.

## Mirroring

When the app language is Arabic the page is `dir="rtl"`:

- Layout uses logical properties (`inline-start`, `inline-end`), so it
  mirrors by itself.
- Icons that point along the reading direction (back, forward) turn round.
- The language switch, tabs and carousel follow the reading direction for
  the arrow keys.
- The mark, the QR code and the woven pattern do not mirror.
- Text typed by people takes its own direction with `dir="auto"`, so a Latin
  name on an Arabic page reads correctly and stays on the page's side.
- Arabic text never gets extra letter spacing.

## Pages that are still English only

`apps/web/i18n/englishOnly.ts` lists the pages whose text is not in the
strings files yet. They stay English and left to right whatever language the
reader chose, so an Arabic phone never sees an English page mirrored. When a
screen moves its text into the strings files, its thread takes the path off
the list in the same pull request.

`/clip` stays English only, and unchanged, until Parth writes "people test
done", because testers use it.

## Fonts

- Latin: Albert Sans. Arabic: Readex Pro. Urdu lines use their own stack
  (`--font-urdu`), because Readex Pro has no Urdu letters.
- Readex Pro also lacks پ چ ژ گ ڤ. A caption that contains one draws that
  letter with the phone's own Arabic font.
