# How the glossary was verified

Checked on 10 December 2026. `glossary.json` has 138 entries: 131 are
`verified` and 7 are `needs_review`. Since 11 December 2026 every entry also
says whether the term is distinctive: 93 are and 45 are not. See
"Distinctive terms" below. Since 13 December 2026 every entry also points to
a place in Al Dhafra and to the recurring events where a visitor can meet the
term, for the Word passport. See "Places and times of year" below. On 17
December 2026 every place and time of year was checked against its sources
again. See "Checked again on 17 December 2026" below.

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
`asayel`, `saqr-hurr`, `agal`, `fasila`, `saaf`, `rub-al-khali`,
`madinat-zayed`, `tila`, `diyeen`, `qaffal`, `harees`, `thareed`,
`luqaimat`, `machboos`, `saloona`, `loomi`. Five of them have a spelling
that can read as something else: أصايل is also a woman's name, تيلة with the
attached particle for "so" matches فتيلة ("wick"), صالونة becomes "his
salon" after normalising, لومي can read as "my blame", and the variant مكبوس
is also a word for pickled food in Levantine Arabic. The other readings are
uncommon, so the five stay distinctive.

Marked not distinctive, but could be argued the other way: `mafrooda`,
`thaniya`, `jadhaa`, `naqa`, `baeer`, `qarya-turathiyya`, `bisr`, `abaya`,
`badu`, `sidr`, `katheeb`, `finjan`, `hail`, `dibs`.

### One spelling removed

`ghais` (غيص) lost its variant غواص on 11 December 2026. It is the everyday
word for any diver, so keeping it would have made a distinctive term match
ordinary speech. The source page still gives it as a gloss of غيص.

## Places and times of year

Added on 13 December 2026 for the Word passport, which shows each heritage
word a visitor has heard with a place in Al Dhafra and a time of year to
come back. Every entry now has two more fields:

- `place`: the id of a place in `events.json`.
- `events`: the ids of the recurring events in `events.json` where a visitor
  can see or hear the term, best first. The months of the first event are the
  time of year to come back.

No other field of any entry changed, so the heritage term scores do not move.

`events.json` has 10 places and 9 recurring events. Each event lists its
editions that began on or after 1 January 2024, up to the editions already
announced, with passages from Abu Dhabi Media Office pages that give the
first and last day and the place. An event's `months` are exactly the months
its listed editions cover.

| Event | Place | Months | Editions listed |
| --- | --- | --- | --- |
| Al Dhafra Festival (the stages in Madinat Zayed) | Madinat Zayed | December, January | 5 |
| Al Dhafra Camel Racing Festival | Al Dhafra Racetrack | October | 2 race days |
| Liwa Dates Festival | Liwa | July | 3 |
| Al Dhafra Dates Festival | Madinat Zayed | October | 2 |
| Liwa International Festival | Liwa | December, January | 3 |
| Al Dhafra Book Festival | Madinat Zayed | December, January | 2 |
| Historic Dalma Race Festival | Dalma Island | April, May, June, October, November | 3 |
| Al Sila Marine Festival | Al Sila | November, December | 3 |
| Al Dhafra Maritime Festival | Al Mugheirah | February | 2 |

### No source, no date

1. An edition is listed only when an official page gives its dates and says
   it was held at the event's place. A test checks that the passages of
   every edition name the event, name the place apart from the event's own
   name, and contain the month and the year of the first and the last day.
2. The months of an event are the months its editions cover and nothing
   more. A test recomputes them.
3. An entry points to an event only when one of its passages names the
   event or comes from a page about one of the event's editions. It points
   to a place only when a passage names the place or one of its events is
   held there. An entry that is itself a place or an event points to itself.
   Tests check every link.
4. Most links rest on the passages the entries already had. 14 new passages
   for 13 entries are under `visit_evidence` in `evidence.json`.
5. Every Arabic name of a place or an event was seen on an Arabic page:
   the Arabic version of a Media Office article, or for غياثي the Arabic
   Wikipedia article on Al Dhafra.

### Coverage

| Category | Entries | With an event, so a time of year | With a place only |
| --- | --- | --- | --- |
| `camels_mazayna` | 23 | 23 | 0 |
| `dates_palms` | 17 | 17 | 0 |
| `falconry` | 11 | 11 | 0 |
| `nabati_poetry` | 8 | 8 | 0 |
| `crafts` | 9 | 9 | 0 |
| `desert_life` | 17 | 10 | 7 |
| `pearling_sea` | 20 | 7 | 13 |
| `food_hospitality` | 20 | 20 | 0 |
| `festival_events` | 13 | 13 | 0 |
| Total | 138 | 118 | 20 |

Every entry has a place. The 20 with a place only are the nine pearling
words (`ghaus`, `ghais`, `seib`, `diyeen`, `qaffal`, `naham`, `tawwash`,
`mahar`, `lulu`), which point to Dalma Island because it was a market for
pearls and none of the Al Dhafra events found names pearling, and `nokhada`,
`sir-bani-yas`, `gargoor`, `kanaad`, `badu`, `ghayathi`, `ghaf`, `sidr`,
`falaj`, `bani-yas` and `al-dhafra`. The pearling activities that were found
belong to the Maritime Heritage Festival, which is held on the Abu Dhabi
Corniche, not in Al Dhafra.

### Choices that are easy to change

- The Al Dhafra Festival has stages in other places too. Only the stages that
  the pages place in Madinat Zayed are listed: the Madinat Zayed stage in
  December and the final in January. The 20th edition's final (12 to 19
  December 2026) and Elite Rounds (3 to 12 January 2027) are left out because
  the announcement gives no place for them, although past finals were in
  Madinat Zayed. Since 17 December 2026 the event has a `name_with_place`,
  "Al Dhafra Festival in Madinat Zayed" and "مهرجان الظفرة في مدينة زايد",
  which the word pages and the Word passport show, so that nobody takes
  December and January for the whole festival. A test requires this name for
  every event whose editions cover only stages, and builds it from the event's
  and the place's names, which were both seen on Arabic pages.
- An edition of the Al Dhafra Festival is a whole season, from October to
  January. The 17th edition began in October 2023, so its final stage in
  Madinat Zayed, 20 January to 8 February 2024, is not listed although it
  ended after 1 January 2024. Listing it would add February, which no later
  edition covers.
- The camel racing pages report race days, not the first and last day of an
  edition. Those editions are single days, marked `dates_cover: day`.
- The Historic Dalma Race Festival moves: April to May 2024, May to June 2025,
  October to November 2026. Its months list all five, so a screen should not
  present them as one season.
- The Liwa International Festival links to its Visit Abu Dhabi page, which is
  written for visitors and shows the coming edition. Visit Abu Dhabi event
  pages are only up while an event is current, so `check_evidence.py` will
  report the link when it moves. All other links are Media Office
  announcements, which stay up.
- The Liwa International Festival's place is Liwa, as in the 2025 and 2027
  announcements. The entry `tal-moreeb` points to Tal Moreeb, the dune it is
  held around.
- Left out: the Al Dhafra Grand Kingfish Championships, because the pages
  give a range of months and changing or unnamed places, not dates at one
  place; the Liwa Dates Festival and Auction, a separate autumn event that
  no entry needs; and one-off events such as the first Ghayathi Falcons
  Championship.

### Found along the way

- The Media Office events calendar (`/en/abu-dhabi-events/`) disagrees with
  the articles for four editions, so the articles are used and the calendar
  is not cited: Liwa Dates Festival 2025 (calendar 17 to 30 July, articles 14
  to 27 July), the Madinat Zayed stage of 2025 (calendar 10 to 18 December,
  article 13 to 20 December), Al Sila Marine Festival 2025 (calendar 3 to 7
  December, English and Arabic articles 7 to 16 November) and Al Dhafra Book
  Festival 2024 (calendar 4 to 10 December, article 9 to 15 December).
- `ghaf` and `sidr` said the tree is "named among the plants of the Liwa
  area". On the Arabic Liwa Oasis article the passage is about the Al Wudaihi
  forests of the Madinat Zayed sector, so their place is Madinat Zayed. The
  text waited until the people test was done and was corrected on 17
  December 2026: "Ghaf is one of the trees of the Al Wudaihi forests in the
  Madinat Zayed sector of Al Dhafra", and the same for sidr.
- `yedaa` needs review. The Al Dhafra Camel Racing Festival runs races for an
  age group that its pages call Eydha in English and الإيذاع in Arabic, which
  may help the Arabic speaker who decides that entry.

### Checked again on 17 December 2026

Every place and every time of year in the glossary was read against its own
source again.

1. `check_evidence.py` re-read every page: all passages of the 138 entries
   and the 9 events, every spelling and every Arabic name are still on their
   pages, and every event link opens. The Visit Abu Dhabi page of the Liwa
   International Festival shows 11 December 2026 to 2 January 2027, which
   matches December and January.
2. The Media Office site map of 16 December 2026 has no newer edition of any
   of the 9 events, so no month changes.
3. The Al Dhafra Festival read as if the whole festival were in December and
   January, while its page says the festival begins on 27 October. Its first
   two stages are in Al Ain and Abu Dhabi, outside Al Dhafra, so its months
   stay those of Madinat Zayed and the screens now name it "Al Dhafra
   Festival in Madinat Zayed" (see "Choices that are easy to change"). The
   festival's own entry, `mahrajan-al-dhafra`, now also says that its season
   starts in late October, with stages across Abu Dhabi, Al Ain and Al
   Dhafra, quoted from the 20th edition's page.
4. `ghaf` and `sidr` now name the Al Wudaihi forests of the Madinat Zayed
   sector, as their passage does (see "Found along the way").
5. `bani-yas` says men from Liwa were pearl divers on the coast in summer.
   Its passage now quotes the whole sentence, which says "during the summer
   months".
6. No date was removed, because every date has a passage that gives it. The
   months of the events come from their editions, and these are the other
   times of year that the texts give, each with its passage: the rutab
   harvest season of the Liwa Dates Festival (`mahrajan-liwa-lil-rutab`,
   `rutab`, `bisr`, `qaidh`), the summer months of pearl diving (the pearling
   words and `bani-yas`), the peak summer season (`qaidh`), the summer
   programme of Noukhthat Abu Dhabi (`nokhada`), the falconry hunting season
   (`sayd-bil-suqoor`, `hubara`), the 11 rutab contests of 2026
   (`mazayna-al-rutab`), the 20th edition of the Al Dhafra Festival
   (`muhajjanat`), the Camel Mazayna Season (`mazayna`) and the Elite Rounds
   that end it (`ashwat-al-rumooz`). The texts also give three years, each
   with its passage too: 2015 for `razeef` and 2011 for `sadu` on UNESCO's
   lists, and 2017 for the name Al Dhafra (`al-dhafra`).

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
| `wam.ae` | Pages are built in the browser and come back empty to a plain download. A headless browser shows the text (checked on 13 December 2026), but `check_evidence.py` cannot re-read it that way, so WAM is not quoted. The Media Office carries the same announcements. |
| `aldhafrafestival.ae`, `liwadatefestival.ae` | On 13 December 2026 both showed only a "Coming Soon" page. On 10 December they could not be reached. |
| `emiratesfalconersclub.com`, `torath.gov.ae`, `cultureall.ae` | Could not be reached from the machine that built the glossary. |
| The Abu Dhabi Heritage Authority | No website of its own was found (`aha.gov.ae`, `abudhabiheritage.ae` and `torath.gov.ae` did not answer). Its festivals are announced on the Media Office, which is what was used. |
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
`events.json` and confirms that each passage, each spelling and each Arabic
name is still there, and that each event link still opens. It needs internet
access, so CI does not run it.

```bash
python3 packages/glossary/scripts/check_evidence.py --cache /tmp/glossary-pages
```

To add or change an entry, update `glossary.json` and `evidence.json`
together, run the script, then run the tests. To add an edition of an event,
add it to `events.json` with its passages, newest first, and update the
event's `months` if the edition covers a new month. The tests say what is
missing.
