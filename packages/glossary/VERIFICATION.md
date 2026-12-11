# How the glossary was verified

Checked on 10 December 2026. `glossary.json` has 138 entries: 131 are
`verified` and 7 are `needs_review`. Since 11 December 2026 every entry also
says whether the term is distinctive: 93 are and 45 are not. See
"Distinctive terms" below.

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

## Distinctive terms

Every entry has a `distinctive` flag. It lets the heritage term accuracy
metric report a score on distinctive terms only, so that everyday words such
as the words for dates or majlis cannot flatter the result.

| Category | Distinctive | Not distinctive |
| --- | --- | --- |
| `camels_mazayna` | 10 | 13 |
| `dates_palms` | 12 | 5 |
| `falconry` | 7 | 4 |
| `nabati_poetry` | 7 | 1 |
| `crafts` | 8 | 1 |
| `desert_life` | 14 | 3 |
| `pearling_sea` | 12 | 8 |
| `food_hospitality` | 11 | 9 |
| `festival_events` | 12 | 1 |
| Total | 93 | 45 |

The rule:

- `true`: dialect or specialist heritage vocabulary such as مزاينة، نوخذة
  or سدو, a named Al Dhafra event, or an Al Dhafra place name.
- `false`: ordinary Arabic that turns up on any topic, or a term with a
  spelling that reads as an everyday word once the metric normalises the
  text and allows attached particles.
- The question is whether the word belongs to general Arabic, not whether
  Emiratis use it every day. كندورة and غترة are daily words in the UAE and
  still count as distinctive.
- Where it was hard to decide, the flag leans to `false`. A term left out
  of the distinctive score costs little. An everyday word left in makes the
  score look better than it is.

The flag is a judgement. It does not come from a source, and no native
speaker has checked it yet. The 7 entries that need review carry a flag like
every other entry. Their text and status did not change.

### Entries that are not distinctive

| id | Term | Why it is not distinctive |
| --- | --- | --- |
| `mahaliyat` | محليات | Ordinary word for local things. |
| `wadh` | وضح | Same letters as the common verb for "made clear". |
| `mafrooda` | مفرودة | Ordinary adjective, "spread out". |
| `haqayiq` | حقايق | Dialect spelling of the word for "facts". |
| `laqiya` | لقية | After normalising it reads as "he found it". |
| `thaniya` | ثنية | Ordinary word for a fold. The plural is part of a common phrase for "within". |
| `jadhaa` | جذعة | After normalising it reads as "its trunk". |
| `hayel` | حايل | Common spelling of the word for a barrier and of the city of Hail. |
| `ibl` | إبل | General Arabic word for camels. With the attached particle for "with" it also matches the place name بابل. |
| `naqa` | ناقة | General Arabic word for a female camel. |
| `baeer` | بعير | General Arabic word for a camel. |
| `qaoud` | قعود | Ordinary word for "sitting". |
| `mudammer` | مضمر | Ordinary word for "implied" or "hidden". |
| `qarya-turathiyya` | قرية تراثية | Two ordinary words that fit any heritage village anywhere. |
| `nakhla` | نخلة | General Arabic word for a palm tree. |
| `rutab` | رطب | General Arabic word for fresh dates, and the same letters as "moist". |
| `tamr` | تمر | General Arabic word for dates. |
| `bisr` | بسر | Same letters as "with a secret". |
| `leef` | ليف | Ordinary word for fibre. |
| `saqr` | صقر | General Arabic word for a falcon, and a man's name. |
| `shaheen` | شاهين | A common man's name and family name. |
| `burqa` | برقع | Also the face covering, which is the more common meaning. |
| `wakr` | وكر | Ordinary word for a nest or den, used for any hideout. |
| `qasida` | قصيدة | General Arabic word for a poem. |
| `abaya` | عباءة | General Arabic word for the garment, used across the Arab world. |
| `badu` | بدو | General Arabic word for Bedouin. The variant بدوي is also a family name. |
| `sidr` | سدر | A tree name used across the Arab world. |
| `katheeb` | كثيب | Standard Arabic word for a dune, used in any text about deserts. |
| `ghaus` | غوص | Ordinary word for any kind of diving. |
| `seib` | سيب | Reads as "leave it" in several dialects. |
| `mahar` | محار | General Arabic word for shells and oysters. |
| `lulu` | لؤلؤ | General Arabic word for pearls. |
| `mahmal` | محمل | Same letters as ordinary words for "loaded" and "carrier". |
| `boom` | بوم | Same letters as the word for an owl. |
| `shira` | شراع | General Arabic word for a sail. |
| `tajdeef` | تجديف | Ordinary word for any rowing, and for blasphemy. |
| `gahwa` | قهوة | General Arabic word for coffee. |
| `finjan` | فنجان | General Arabic word for a small cup. |
| `hail` | هيل | Everyday kitchen word for cardamom. |
| `khameer` | خمير | Ordinary word for leavened dough. |
| `regag` | رقاق | Same letters as the plural of "thin". |
| `laban-hamidh` | لبن حامض | Two ordinary words, "sour milk". |
| `dibs` | دبس | General Arabic word for molasses and fruit syrup. |
| `halib-al-ibl` | حليب الإبل | Two general words, "camel milk". |
| `majlis` | مجلس | Ordinary word for a council, a session or a sitting room. |

### Closest calls

An Arabic speaker should look at these first.

Marked distinctive, but could be argued the other way: `muhajjanat`,
`saqr-hurr`, `agal`, `fasila`, `saaf`, `rub-al-khali`, `madinat-zayed`,
`diyeen`, `qaffal`, `harees`, `thareed`, `luqaimat`, `machboos`, `saloona`,
`loomi`. Three of them have a spelling that can read as something else:
صالونة becomes "his salon" after normalising, لومي can read as "my blame",
and the variant مكبوس is also a word for pickled food in Levantine Arabic.
The other readings are uncommon, so the three stay distinctive.

Marked not distinctive, but could be argued the other way: `mafrooda`,
`thaniya`, `jadhaa`, `naqa`, `baeer`, `qarya-turathiyya`, `bisr`, `abaya`,
`badu`, `sidr`, `katheeb`, `finjan`, `hail`, `dibs`.

### One spelling removed

`ghais` (غيص) lost its variant غواص on 11 December 2026. It is the everyday
word for any diver, so keeping it would have made a distinctive term match
ordinary speech. The source page still gives it as a gloss of غيص.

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
   All of these entries are now marked `distinctive: false`, so a score on
   distinctive terms leaves them out. They still count in a score over all
   terms, so check their `per_term` counts before trusting that one.
6. Terms stored with the article. `العيالة`, `الدلة` and `التلي` keep the
   article because the bare words collide with everyday words after
   normalisation (for example the bare form of al-ayyala reads as "his
   children").
7. Spellings confirmed through another form. For 7 entries the page named in
   `spelling_seen_at` shows a variant and not the main spelling:
   `sibaq-al-hijin`, `tamr`, `khalas`, `fasila`, `saqqar`, `shir-nabati`, `laban-hamidh`.
   The glossary has 49 variants. 12 of them are not on that page and were
   seen on another Arabic page instead. The variant of `rakib-ali` has no
   page at all, which is why that entry needs review. All the others are
   regular plural, definite or alternative forms of a spelling that was
   seen.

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
