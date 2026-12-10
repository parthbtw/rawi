# How the glossary was verified

Checked on 10 December 2026. `glossary.json` has 138 entries: 131 are
`verified` and 7 are `needs_review`.

| Category | Entries | Verified | Needs review |
| --- | --- | --- | --- |
| `camels_mazayna` | 23 | 21 | 2 |
| `dates_palms` | 17 | 17 | 0 |
| `falconry` | 11 | 11 | 0 |
| `nabati_poetry` | 8 | 7 | 1 |
| `crafts` | 9 | 7 | 2 |
| `desert_life` | 17 | 16 | 1 |
| `pearling_sea` | 20 | 20 | 0 |
| `food_hospitality` | 20 | 19 | 1 |
| `festival_events` | 13 | 13 | 0 |
| Total | 138 | 131 | 7 |

## What verified means

An entry is `verified` only when all three of these were found on a page that
could be opened and read:

1. The explanation. `evidence.json` holds the exact passages under `quotes`,
   and the entry's `source_url` is one of the pages they come from.
2. The Arabic spelling. The term or one of its variants appears on an Arabic
   page, named in `spelling_seen_at`. That page is the Arabic version of an
   Abu Dhabi Media Office article or an Arabic Wikipedia article.
3. The Al Dhafra connection. Each claim in `al_dhafra_connection` has a
   passage under `connection_evidence`.

An entry that passed the first check but not all three is `needs_review`, and
its `review_note` says what is missing. A term with no supporting page was
left out.

The check is mechanical: a script compared every passage with the saved text
of its page. It proves the words are on the page. It does not prove the page
is right, so a reader who knows the dialect should still read the list.

## Entries that need review

| id | Term | Why |
| --- | --- | --- |
| `yedaa` | إيذاع | The source lists Yedaa' beside Thanaya and Hool, which are plural forms. It may be the plural of jadhaa, the same age class. An Arabic speaker should decide whether to merge the two entries. |
| `rakib-ali` | راكب آلي | The Arabic spelling was not found on any Arabic page that was checked. The English term comes from the source. |
| `razeef` | رزيف | The source says Al Razeef was inscribed by UNESCO in 2015, which is the listing of Al-Razfa. It may be the same art as razfa. An Arabic speaker should decide whether to merge the two entries. |
| `kandura` | كندورة | The only Arabic page that showed this spelling describes a different garment with the same name. |
| `jilafa` | جلافة | The meaning comes from matching the English and Arabic versions of one sentence. No page defines the word. |
| `mahadir-liwa` | محاضر ليوا | The source uses the name but does not explain the word mahadir. Reading it as settlements is an inference. |
| `khameer` | خمير | The Arabic spelling was found only in a list of page titles, not in a sentence about the bread. |

## Sources

The page cited in `source_url`, by site:

| Site | Entries |
| --- | --- |
| Abu Dhabi Media Office articles (`www.mediaoffice.abudhabi`) | 60 |
| English Wikipedia | 33 |
| Arabic Wikipedia | 29 |
| UNESCO Intangible Cultural Heritage pages (`ich.unesco.org`) | 16 |

Every Media Office article has an Arabic version at the same address with
`/ar/` in place of `/en/`. Those Arabic versions are where most spellings
were confirmed.

Sites that were not used:

| Site | Why |
| --- | --- |
| `abudhabiculture.ae` | Its `robots.txt` tells automated readers to stay out, so it was not read. It is the best place for a person to check entries by hand. |
| `wam.ae` | Pages are built in the browser and came back empty. The Media Office carries the same announcements. |
| `aldhafrafestival.ae`, `liwadatefestival.ae`, `emiratesfalconersclub.com`, `torath.gov.ae`, `cultureall.ae` | Could not be reached from the machine that built the glossary. |
| `britannica.com` | Refused the request. |

## Limits to know about

1. General connections. For 29 entries on food, dress, crafts, boats and performing
   arts, the Al Dhafra connection is about the kind of thing, not the term
   itself. For example, a dish is linked through the cooking contests at Al
   Dhafra festivals, because no page that could be read ties that dish to the
   region by name. These are: `ayyala`, `razfa`, `razeef`, `yola`, `sadu`, `talli`, `bisht`, `kandura`, `ghutra`, `agal`, `abaya`, `jalboot`, `sanbouk`, `boom`, `gahwa`, `dallah`, `finjan`, `hail`, `harees`, `luqaimat`, `khameer`, `regag`, `machboos`, `thareed`, `balaleet`, `khabeesa`, `saloona`, `bezar`, `loomi`.
2. Meanings read from two language versions. For 16 entries the Arabic
   word and its English meaning come from the Arabic and English versions of
   the same article, not from a page that defines the word:
   `mahaliyat`, `muhajjanat`, `mahalib`, `mikhrafa`, `fasila`, `idhq`, `khoos`, `tila`, `karabi`, `kanaad`, `laban-hamidh`, `sana`, `hail`, `shira`, `tajdeef`, `jilafa`.
   The Arabic names of the festivals, markets and contests were read the
   same way.
3. Short explanations. An explanation says only what its source says. The
   Media Office articles name the camel age classes and the date varieties
   but do not describe them, so those entries are brief.
4. Wikipedia. 62 entries cite English or Arabic Wikipedia because no official
   page that could be read explains the term. Treat them as the first ones
   to replace when a better source is found.
5. Everyday words. Some terms are also ordinary Arabic words, or become one
   once the metric normalises the text and allows attached particles. They
   can be counted in a transcript that is not about heritage:
   تمر، رطب، وضح، محليات، مضمر، قعود، حايل، لقية، ثنية، وكر، نخل، ليف،
   مجلس، محمل، بوم، سيب، تجديف، رقاق، خمير، برقع، غوص، حقايق.
   صقر and شاهين are also men's names, and إبل matches the place name بابل
   through the attached particle for "with".
   Check their `per_term` counts before trusting a heritage score.
6. Terms stored with the article. `العيالة`, `الدلة` and `التلي` keep the
   article because the bare words collide with everyday words after
   normalisation (for example the bare form of al-ayyala reads as "his
   children").
7. Spellings confirmed through another form. For 7 entries the page named in
   `spelling_seen_at` shows a variant and not the main spelling:
   `sibaq-al-hijin`, `tamr`, `khalas`, `fasila`, `saqqar`, `shir-nabati`, `laban-hamidh`.
   12 of the 49 variants are not on that page and were seen on another
   Arabic page instead. All of these are regular plural, definite or
   alternative forms of a spelling that was seen.

## Terms left out

These were considered and dropped, because guessing was not allowed:

- No page that could be read supports the meaning or the Al Dhafra
  connection: منقلة، سبوق، ملواح، قرناس، درور، فوالة، نهمة، حناء، كحل، خنجر،
  بخور، مبخرة، ضب، مها، ريم، سهيل، مطية، ناموس، جباب، محماس، ربابة، عازي،
  شاعر المليون، بيرق، دانة، سبخة، عصيدة.
- The word is too common in another sense to be safe in the metric or in the
  app: خلاص، فرض، حقة، حول، شوط، حوار، بكرة، جمل، بر، سمر، شاشة، حضرة،
  أهلة، كرب، خيمة، بيت الشعر، رموز، ونة، فطام، شلة، شيلة، السلع، المرفأ.

## Checking again

`scripts/check_evidence.py` downloads every page named in `evidence.json` and
confirms that each passage and each spelling is still there. It needs
internet access, so CI does not run it.

```bash
python3 packages/glossary/scripts/check_evidence.py --cache /tmp/glossary-pages
```

To add or change an entry, update `glossary.json` and `evidence.json`
together, run the script, then run the tests.
