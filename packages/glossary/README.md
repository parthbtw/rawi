# packages/glossary

The Al Dhafra heritage glossary. `glossary.json` is the single list of terms
that the web app explains and that the heritage term accuracy metric scores.
`glossary.schema.json` defines the shape of every entry.

The web app imports it as `@rawi/glossary`. The eval package reads it with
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
| `source_url` | A page that actually supports the explanation. |
| `status` | `verified` once checked against the source, otherwise `needs_review`. |

## Verification

`evidence.json` has one record per entry: the passages that support the
explanation, the Arabic page where the spelling was seen, the passages that
support the Al Dhafra connection, and a note for every entry that still
needs review. `VERIFICATION.md` explains the method, lists the entries that
need review, and lists the limits and the terms that were left out.

When you add or change an entry, change `glossary.json` and `evidence.json`
together. Mark an entry `verified` only when all three checks in
`VERIFICATION.md` pass. Then re-check the sources, which needs internet
access:

```bash
python3 packages/glossary/scripts/check_evidence.py
```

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
