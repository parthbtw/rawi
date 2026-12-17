# packages/glossary

The Al Dhafra heritage glossary. `glossary.json` is the single list of terms
that the web app explains and that the heritage term accuracy metric scores.
`glossary.schema.json` defines the shape of every entry.

`events.json` lists the places in Al Dhafra and the recurring events held
there, with dated editions quoted from official pages. Every glossary entry
points to one place and to the events where a visitor can meet the term, so
the Word passport can say where to go and at what time of year.
`events.schema.json` defines its shape.

`explanations-ar.json` holds the Arabic of every entry's `explanation_en` and
`al_dhafra_connection`, for the app's Arabic mode. See "Arabic explanations"
below. `explanations-ar.schema.json` defines its shape.

The web app imports them as `@rawi/glossary`, `@rawi/glossary/events` and
`@rawi/glossary/explanations-ar`. The eval package reads the glossary with
`rawi_eval.load_glossary`.

## Entry fields

| Field | Meaning |
| --- | --- |
| `id` | Stable identifier, lowercase Latin letters, digits and hyphens. Never rename or reuse one. |
| `term` | The Arabic term in its most common spelling, without the definite article unless the article is part of a fixed name, or the bare word would collide with an everyday word once the metric normalises it. |
| `variants` | Other accepted spellings. The metric counts any of them as a match. |
| `transliteration` | The term in Latin letters. |
| `explanation_en` | Short English explanation, two sentences at most. |
| `category` | One of `camels_mazayna`, `dates_palms`, `falconry`, `nabati_poetry`, `crafts`, `desert_life`, `pearling_sea`, `food_hospitality`, `festival_events`. |
| `distinctive` | `true` for dialect or specialist heritage vocabulary and for named Al Dhafra events and places. `false` for ordinary Arabic that turns up on any topic, and for a term with a spelling that reads as an everyday word once the metric normalises it. |
| `al_dhafra_connection` | How the term connects to the Al Dhafra region. |
| `place` | The id of a place in `events.json` that the term points a visitor to, or `null`. |
| `events` | The ids of events in `events.json` where a visitor can see or hear the term, best first. Empty when no official page ties the term to an event. |
| `source_url` | A page that actually supports the explanation. |
| `status` | `verified` once checked against the source, otherwise `needs_review`. |

## Verification

`evidence.json` has one record per entry: the passages that support the
explanation, the Arabic page where the spelling was seen, the passages that
support the Al Dhafra connection, the passages that back its place and
events where the other passages do not (`visit_evidence`), and a note for
every entry that still needs review. `VERIFICATION.md` explains the method,
lists the entries that need review, and lists the limits and the terms that
were left out.

When you add or change an entry, change `glossary.json` and `evidence.json`
together. Mark an entry `verified` only when all three checks in
`VERIFICATION.md` pass. Then re-check the sources, which needs internet
access:

```bash
python3 packages/glossary/scripts/check_evidence.py
```

## Places and events

`events.json` has two lists.

- `places`: an id, English names (the first is the one to show), the Arabic
  name, the Arabic page where that name was seen, and the glossary entry for
  the place when there is one.
- `events`: an id, English names, the Arabic name and where it was seen, the
  glossary entry for the event, its place, its `months`, a `link` for a
  visitor with its Arabic twin `link_ar`, the `source` that publishes the
  link, and its `editions`, newest first.

Every edition has a label, a first and last day, `dates_cover` (`edition`,
`stage` or `day`) and the passages that give those dates and the place. An
event's `months` are exactly the months its editions cover, in calendar
order from the start of its season, so a winter event reads `[12, 1]`.

The rule is no source, no date. The tests check that every edition's
passages name the event and the place and give the month and year of its
first and last day, and that every place and event of a glossary entry is
backed by a passage in `evidence.json`. `VERIFICATION.md` has the method,
the coverage per category and the choices made.

To show where and when for a term, show the first English name of the
term's place. When the term has events, add the first event's English name,
its months and its link. When it has none, show the place alone, with no
time of year.

## Arabic explanations

The English in `glossary.json` stays the source. `explanations-ar.json` keeps
each Arabic text next to the English it was translated from, one entry per
glossary entry, in the same order.

The Arabic was translated by machine and no native speaker has checked it
yet, so `native_speaker_checked` is `false` and the app says so under every
Arabic meaning. Set it to `true` only once a native speaker has read and
corrected every text.

When you change an English `explanation_en` or `al_dhafra_connection`,
translate the new English and update both `en` and `ar` of that entry in
`explanations-ar.json`. A test fails until they match. The app shows the
Arabic only while its `en` equals the glossary's English, and shows the
English otherwise. When you add an entry, add its Arabic too.

## The distinctive flag

The flag lets the heritage term accuracy metric report a score on
distinctive terms only, so that everyday words such as تمر or مجلس cannot
flatter it. `VERIFICATION.md` has the
rule, the reason for every entry marked `false`, and the closest calls.

When you add an entry, set the flag by that rule, and when in doubt set it
to `false`. Every entry marked `false` needs a row in the "Entries that are
not distinctive" table in `VERIFICATION.md`. A test keeps the table and the
flags in step.

## Spelling notes for the metric

The metric normalises text first, so you do not need variants that differ
only in diacritics, alef forms, ta marbuta or alef maqsura. It also accepts
the attached particles for "and", "the", "with", "for" and "like" in front
of a term. It does not strip endings, so add plural or possessive forms as
variants when they should count.

Only the first word of a term gets the particle handling. A term of two or
more words where a later word takes the article needs that form as a
variant, as in `الشعر النبطي` for `شعر نبطي`.

## Run the checks

```bash
cd packages/glossary
uv sync
uv run pytest
```
