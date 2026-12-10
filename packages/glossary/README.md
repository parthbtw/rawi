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
| `term` | The Arabic term in its most common spelling, without the definite article unless the article is part of a fixed name. |
| `variants` | Other accepted spellings. The metric counts any of them as a match. |
| `transliteration` | The term in Latin letters. |
| `explanation_en` | Short English explanation, two sentences at most. |
| `category` | One of `camels_mazayna`, `dates_palms`, `falconry`, `nabati_poetry`, `crafts`, `desert_life`, `pearling_sea`, `food_hospitality`, `festival_events`. |
| `al_dhafra_connection` | How the term connects to the Al Dhafra region. |
| `source_url` | A page that actually supports the explanation. |
| `status` | `verified` once checked against the source, otherwise `needs_review`. |

## Spelling notes for the metric

The metric normalises text first, so you do not need variants that differ
only in diacritics, alef forms, ta marbuta or alef maqsura. It also accepts
the attached particles for "and", "the", "with", "for" and "like" in front
of a term. It does not strip endings, so add plural or possessive forms as
variants when they should count.

## Run the checks

```bash
cd packages/glossary
uv sync
uv run pytest
```
