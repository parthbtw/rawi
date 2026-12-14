# Benchmark

How well each speech model transcribes Emirati Arabic. The bake-off scripts
in `ml/scripts` write the results tables below. Do not edit a table by hand.

## Test sets

| Test set | Source | Use |
| --- | --- | --- |
| Mixat test | Mixat, from MBZUAI. The test split is in `sqrk/mixat-tri` on Hugging Face, split `test`, 1,585 clips | For models, scoring only. Never used to train, tune or choose a model. |
| Casablanca Emirati test | `UBC-NLP/Casablanca` on Hugging Face, config `UAE`, split `test`, 813 clips | For models, scoring only. Never used to train, tune or choose a model. |

A few chosen test clips are also played back in the app and in the people
test, and ten clips drawn by a fixed rule are planned for the listener
study. A clip chosen for playback never informs a training or tuning
decision. The clips are listed under "Playback clips" below.

There is a third set, the heritage test set, because the two public test
sets hold almost no heritage terms:

| Test set | Source | Use |
| --- | --- | --- |
| Heritage test | 156 sentences written for this project, each with at least one distinctive glossary term, voiced by text to speech with the two UAE Arabic voices of Azure Speech. The sentences are in `ml/heritage/test_manifest.jsonl`, which is frozen. The audio is kept outside git. | Scoring only. No sentence and no voice of it is in the training data. |

The heritage test set is synthetic speech. Its sentences were written for
this project and voiced by text to speech, and they have not been checked by
a native speaker. A score on it shows whether a model writes heritage terms
when they are clearly spoken by a synthetic voice. It does not show how the
model does on real Emirati speakers.

## How the models are run

Every model is used unchanged, with its default decoding, on the same audio
converted to 16 kHz mono. The only setting passed is the language:

| Model family | Language setting |
| --- | --- |
| Whisper, Cohere Transcribe | Told the speech is Arabic. |
| OpenAI `gpt-transcribe` | Given Arabic and English as language hints, its documented setting for mixed speech. |
| Gemini 3.5 Transcribe | Detects the language itself. Its only Arabic language code is Egyptian. |

The model IDs and test set revisions are in
`ml/scripts/rawi_bakeoff/config.py`.

The fine-tuned model is run the same way as Cohere Transcribe 2.0, by the
same code and with the same language setting. Its weights are loaded from
the exact revision that its row names.

## Metrics

All three metrics are computed by the `rawi_eval` package in `eval/`, after
the same normalisation of the reference and the model output: alef forms
unified, ta marbuta to ha, alef maqsura to ya, diacritics and tatweel removed,
punctuation removed, digits and Latin case unified.

| Metric | Meaning | Better is |
| --- | --- | --- |
| WER | Word error rate: word substitutions, deletions and insertions divided by the number of reference words, pooled over the test set. | Lower |
| CER | Character error rate: the same at character level, counting spaces. | Lower |
| Heritage term accuracy | Of the glossary terms present in the reference transcripts, the share that also appear in the model's transcripts. Listed spelling variants count as matches, and so do the attached particles for "and", "the", "with", "for" and "like". | Higher |

### Metric versions

A score is only comparable with a score made under the same rules, so the
scoring rules carry a version number. Every saved score names its version,
every table below says which version made it, and a baseline row and a
fine-tuned row are only compared under the same version. A change to the
rules is always a new version. Numbers published under an older version stay
as they are.

| Version | Rules |
| --- | --- |
| 1 | The original bake-off metric. WER and CER as described above. Heritage term accuracy counts every glossary term. |
| 2 | WER and CER exactly as in version 1. Heritage terms are counted only for verified glossary terms that the glossary marks distinctive, so everyday words such as the words for dates or majlis cannot flatter the score. The result is reported as matched out of total, not as a bare percentage. |
| 3 | Heritage terms as in version 2. WER and CER are computed after a standalone "and" (the letter waw written as a word of its own) is joined to the word that follows it, in the reference and in the model output alike. Every version 3 table also shows the plain WER of version 1. |

## Results of the bake-off (metric version 1)

Each row is one model on one test set, used unchanged. WER and CER are
percentages with one decimal place. Clips is the number of clips scored.
Within each test set the best WER comes first.

These are the numbers of the bake-off run of 10 and 11 December 2026,
copied from the results table that run saved. The scripts in `ml/scripts`
write this table from the saved transcripts, and it is not edited by hand
after that.

<!-- results:start -->

| Model | Test set | WER % | CER % | Clips |
| --- | --- | --- | --- | --- |
| Cohere Transcribe 2.0 | Mixat test | 16.5 | 6.2 | 1585 |
| Cohere Transcribe 2.0 Nano | Mixat test | 17.6 | 7.0 | 1585 |
| OpenAI gpt-transcribe (API) | Mixat test | 18.1 | 7.1 | 1585 |
| Cohere Transcribe Arabic 07-2026 | Mixat test | 21.3 | 9.7 | 1585 |
| Whisper large-v3 | Mixat test | 25.8 | 12.7 | 1585 |
| Whisper large-v3-turbo | Mixat test | 26.9 | 13.7 | 1585 |
| Cohere Transcribe 2.0 | Casablanca Emirati test | 37.3 | 10.5 | 813 |
| Cohere Transcribe Arabic 07-2026 | Casablanca Emirati test | 40.4 | 13.3 | 813 |
| OpenAI gpt-transcribe (API) | Casablanca Emirati test | 42.6 | 16.0 | 813 |
| Cohere Transcribe 2.0 Nano | Casablanca Emirati test | 45.3 | 16.6 | 813 |
| Whisper large-v3 | Casablanca Emirati test | 65.4 | 39.9 | 813 |
| Whisper large-v3-turbo | Casablanca Emirati test | 74.6 | 45.4 | 813 |
| Gemini 3.5 Transcribe (API) | both | not run | not run | 0 |

<!-- results:end -->

Notes on this table:

- Gemini 3.5 Transcribe was not run. No Gemini key was set, so the notebook
  skipped it.
- Heritage term accuracy is left out. It is not usable on these two test
  sets: their references hold only 6 glossary term occurrences (Mixat test)
  and 19 (Casablanca Emirati test). It is measured on a separate set that
  is rich in heritage terms.
- Mixat writes the English words of mixed speech in Latin letters. A model
  that writes them in Arabic letters is marked wrong above. The run also
  scored every model against Mixat's second reference, where those words
  are in Arabic letters. Those rows, from the saved score files, under
  metric version 1:

| Model | Test set | Reference | WER % | CER % |
| --- | --- | --- | --- | --- |
| Cohere Transcribe 2.0 | Mixat test | transliteration | 19.3 | 8.4 |
| Cohere Transcribe 2.0 Nano | Mixat test | transliteration | 19.9 | 8.5 |
| OpenAI gpt-transcribe (API) | Mixat test | transliteration | 20.1 | 8.5 |
| Cohere Transcribe Arabic 07-2026 | Mixat test | transliteration | 22.7 | 10.6 |
| Whisper large-v3 | Mixat test | transliteration | 26.7 | 12.6 |
| Whisper large-v3-turbo | Mixat test | transliteration | 27.5 | 13.2 |

## What these results were used for

Parth chose the two base models for fine-tuning, Cohere Transcribe 2.0 and
Whisper large-v3, after seeing the table above. That choice was therefore
made with knowledge of test set results, and it is stated here so a reader
can weigh it. Nothing else is chosen from the test sets. Which of the two
becomes the final model, and which checkpoint, is decided only on dev
slices held out from the training data, by the written rule in
`ml/train/SELECTION.md`, where any change to the rule is dated. The test
sets are never used to train, tune or pick between checkpoints. The one
final test scoring of the frozen winner against version 0 is the go or
no-go check described under "The rule for keeping the fine-tuned model",
and nothing else.

One part of the selection rule is stated here plainly, because it bears on
the heritage numbers of this page. Decided on 12 December 2026, before the
runs it applies to were compared: a run that also trained on the synthetic
heritage clips is preferred when it is within 0.5 points of the best run on
the selection score, which is the average joined WER on the two dev slices.
Such a near tie is settled by how many distinctive heritage terms a run
writes right on the heritage dev slice, 30 sentences held out of the
heritage training set. That slice shares its ten voices with the heritage
training clips, so the comparison favours a run that trained on them, by
design. Outside the 0.5 points the selection score alone decides. The
heritage test set takes no part in the choice.

A second part of the rule bears on the heritage numbers too: the heritage
gate. Decided on 13 December 2026, after the first five runs with the pause
gate were compared and before the last two runs were: a checkpoint is a
candidate only if it writes at least as many distinctive heritage terms
correctly on the heritage dev slice as the unchanged model, 63 of 108. The
unchanged model is Cohere Transcribe 2.0 before any fine-tuning. A
checkpoint must pass the pause gate and the heritage gate. Among those that
pass both, the selection score alone picks the winner, and the near tie
rule stays as it is. Three things about the gate, stated plainly:

- Why it exists. The runs trained without heritage clips wrote fewer
  heritage terms than the unchanged model, 35 to 55 of 108 against 63,
  because they spell the words by sound.
- Its effect on the first five runs with the pause gate. Only the run that
  also trained on the heritage clips passes it, with 100 of 108. The run
  with the best selection score of the five wrote 55 of 108 and is not a
  candidate under the gate. So the gate was decided with those dev results
  known, and it changed which of the five runs leads.
- Its limit. The heritage dev slice shares its voices with the heritage
  training clips, so the gate stops a model getting worse and does not
  measure how much better it is.

The heritage test set takes no part in the gate either. The gate is
written out in `ml/train/SELECTION.md`.

The numbers above are also the baseline that the fine-tuned model is
compared against, on the same test sets and under the same metric version.

## Plain WER and WER with "and" joined

The Casablanca references write the word for "and", the letter waw, as a
word of its own 414 times in 8,559 words, in 281 of the 813 clips. The
models attach it to the next word, which is the usual Arabic spelling:
Cohere Transcribe 2.0 never writes it apart on this test set. Each such
"and" can then be counted as up to two word errors, although the word was
heard right: for Cohere Transcribe 2.0, joining the 414 removes 687 errors.
The Mixat references mostly attach it, with 161 standalone in 41,195 words.

Metric version 3 joins a standalone "and" to the word after it, in the
reference and in the model output alike. A dropped or added "and" is still
an error. The joined number is the fair comparison between models, because
it counts what a model heard and not which of two spellings it uses. That
matters most for a model fine-tuned on Casablanca text, which learns the
Casablanca spelling: under plain WER it could gain on Casablanca and lose on
Mixat without hearing anything differently.

Both numbers for every model of the bake-off, scored from the saved
transcripts on 12 December 2026. The plain column is the published table
above and is not replaced.

| Model | Test set | WER % plain, as published | WER % with "and" joined |
| --- | --- | --- | --- |
| Cohere Transcribe 2.0 | Mixat test | 16.5 | 16.0 |
| Cohere Transcribe 2.0 Nano | Mixat test | 17.6 | 17.2 |
| OpenAI gpt-transcribe (API) | Mixat test | 18.1 | 17.7 |
| Cohere Transcribe Arabic 07-2026 | Mixat test | 21.3 | 19.7 |
| Whisper large-v3 | Mixat test | 25.8 | 25.2 |
| Whisper large-v3-turbo | Mixat test | 26.9 | 26.5 |
| Cohere Transcribe 2.0 | Casablanca Emirati test | 37.3 | 30.7 |
| Cohere Transcribe Arabic 07-2026 | Casablanca Emirati test | 40.4 | 34.3 |
| OpenAI gpt-transcribe (API) | Casablanca Emirati test | 42.6 | 36.8 |
| Cohere Transcribe 2.0 Nano | Casablanca Emirati test | 45.3 | 39.7 |
| Whisper large-v3 | Casablanca Emirati test | 65.4 | 61.6 |
| Whisper large-v3-turbo | Casablanca Emirati test | 74.6 | 71.1 |

The order of the models is the same under both numbers.

### The rule for keeping the fine-tuned model

Fixed on 12 December 2026, before any fine-tuned model was scored on a test
set, and not changed after the scores are seen:

The fine-tuned winner replaces version 0 only if its WER under metric
version 3 is lower than version 0's on both test sets. Version 0 is Cohere
Transcribe 2.0 unchanged: 16.0 on Mixat test and 30.7 on Casablanca Emirati
test. The numbers are compared before rounding: 16.021 on Mixat test (6,574
errors in 41,034 words) and 30.731 on Casablanca Emirati test (2,503 errors
in 8,145 words). The rule uses the joined number only.

This is the one time a fine-tuned model is scored on the two test sets. It
is a go or no-go check of one frozen model against version 0, and nothing
else: no checkpoint is picked, tuned or changed because of it.

### The result of the final test scoring

The result is a go. The final test scoring was run once, on 13 December
2026, with `ml/notebooks/score.ipynb` on Colab. The fine-tuned winner has a
lower WER than version 0 on both test sets, compared before rounding:

| Test set | Version 0 | Fine-tuned winner | Lower |
| --- | --- | --- | --- |
| Mixat test | 16.021 (6,574 errors in 41,034 words) | 11.880 (4,875 errors in 41,034 words) | Yes |
| Casablanca Emirati test | 30.731 (2,503 errors in 8,145 words) | 22.627 (1,843 errors in 8,145 words) | Yes |

All 1,585 and 813 clips were scored and none failed. The rounded rows are
in the table under "Results under metric version 3".

The winner is Cohere Transcribe 2.0 fine-tuned with the pauses switch and
the heritage switch on, at learning rate 3e-6, step 568. It was frozen
before this scoring, at revision
`13b28de7bbe81c08aad6e7defa603227b963b16f` of the private weights repo. It
was chosen on the dev slices by the rule in `ml/train/SELECTION.md`. That
file also records that the winner was pushed before the code of the
heritage gate was merged, and that the rule picks the same checkpoint with
the gate and without it.

What a reader should weigh with this result:

- The winner was trained on the Mixat train split and the Casablanca
  Emirati validation split, which come from the same two collections as the
  test sets. No test clip was trained on. The other models in the table
  are general models, used unchanged. So the result shows a gain on speech
  of the kind the winner was trained on. It does not show how large the
  gain is on other Emirati speech.
- The plain WER is lower too: 12.5 against 16.5 on Mixat test and 24.1
  against 37.3 on Casablanca Emirati test.
- Against Mixat's second reference the winner's WER is lower than version
  0's, 17.9 against 18.8, but its CER is higher, 9.2 against 8.4. The
  reason is how the winner writes English words. Checked on the saved
  transcripts on 13 December 2026: the first reference holds 2,584 words
  in Latin letters, in 818 of the 1,585 clips, and the second reference
  writes all of them in Arabic letters. The winner writes 2,361 of the
  2,584 in Latin letters, as Mixat's own text does. Version 0 wrote 1,703
  of them that way. Every such word is counted wrong letter by letter
  against the second reference. In the 818 clips with words in Latin
  letters the winner's CER against the second reference is 14.6 against
  12.2 for version 0, while against the first reference it is 4.2 against
  8.2. In the other 767 clips the two references are nearly the same, and
  the winner's CER is lower against both, 2.9 against 3.9. So the higher
  number comes from which letters the winner writes English words in.

The final test scoring is used up. It was run once, for this checkpoint,
and it is not run again for another checkpoint, whatever later training
produces. The scoring scripts refuse a second fine-tuned checkpoint on the
two test sets while the results folder holds this one.

## Results under metric version 3

This table is where the unchanged baseline, called version 0 in the app, and
the fine-tuned model are compared. Every row is scored from saved
transcripts under metric version 3. WER % plain is the same transcripts
under the rules of version 1. Distinctive heritage terms is shown as matched
of total: of the times a distinctive glossary term is said in the
references, how many the model also wrote.

<!-- results-v3:start -->

Metric version 3. WER and CER after a standalone "and" (waw) is joined to the word that follows it, in references and model output alike. Heritage terms as in version 2.

| Model | Test set | WER % | WER % plain | CER % | Distinctive heritage terms | Clips |
| --- | --- | --- | --- | --- | --- | --- |
| Rawi fine-tuned (revision 13b28de7bbe8) | Mixat test | 11.9 | 12.5 | 3.6 | 1 of 1 | 1585 |
| Cohere Transcribe 2.0 | Mixat test | 16.0 | 16.5 | 6.2 | 0 of 1 | 1585 |
| Cohere Transcribe 2.0 Nano | Mixat test | 17.2 | 17.6 | 6.9 | 0 of 1 | 1585 |
| OpenAI gpt-transcribe (API) | Mixat test | 17.7 | 18.1 | 7.0 | 0 of 1 | 1585 |
| Cohere Transcribe Arabic 07-2026 | Mixat test | 19.7 | 21.3 | 9.5 | 0 of 1 | 1585 |
| Whisper large-v3 | Mixat test | 25.2 | 25.8 | 12.6 | 0 of 1 | 1585 |
| Whisper large-v3-turbo | Mixat test | 26.5 | 26.9 | 13.6 | 0 of 1 | 1585 |
| Rawi fine-tuned (revision 13b28de7bbe8) | Casablanca Emirati test | 22.6 | 24.1 | 7.0 | 6 of 10 | 813 |
| Cohere Transcribe 2.0 | Casablanca Emirati test | 30.7 | 37.3 | 9.6 | 2 of 10 | 813 |
| Cohere Transcribe Arabic 07-2026 | Casablanca Emirati test | 34.3 | 40.4 | 12.4 | 3 of 10 | 813 |
| OpenAI gpt-transcribe (API) | Casablanca Emirati test | 36.8 | 42.6 | 15.1 | 5 of 10 | 813 |
| Cohere Transcribe 2.0 Nano | Casablanca Emirati test | 39.7 | 45.3 | 15.8 | 5 of 10 | 813 |
| Whisper large-v3 | Casablanca Emirati test | 61.6 | 65.4 | 39.4 | 4 of 10 | 813 |
| Whisper large-v3-turbo | Casablanca Emirati test | 71.1 | 74.6 | 45.0 | 4 of 10 | 813 |
| Rawi fine-tuned (revision 13b28de7bbe8) | Heritage test (synthetic speech, not checked by a native speaker) | 4.4 | 4.4 | 0.9 | 181 of 191 | 156 |
| Cohere Transcribe 2.0 | Heritage test (synthetic speech, not checked by a native speaker) | 9.9 | 10.4 | 2.1 | 134 of 191 | 156 |

- WER % plain scores the same transcripts under the rules of metric version 1, as first published.
- Some references write "and" as a word of its own where models attach it to the next word, and the plain number counts that spelling as errors although the word was heard right. WER % treats both spellings alike, so it is the fair comparison between models.
- Distinctive heritage terms: of the times a distinctive glossary term is said in the references, how many the model also wrote, as matched of total. Everyday words such as the words for dates or majlis are not counted.
- The heritage test set: Synthetic speech. The sentences were written for this project and voiced by text to speech. They have not been checked by a native speaker.

Mixat writes the English words of mixed speech in Latin letters. A model that writes them in Arabic letters is marked wrong in the table above. The rows below score the same transcripts against Mixat's second reference, where those words are in Arabic letters.

| Model | Test set | Reference | WER % | CER % |
| --- | --- | --- | --- | --- |
| Rawi fine-tuned (revision 13b28de7bbe8) | Mixat test | transliteration | 17.9 | 9.2 |
| Cohere Transcribe 2.0 | Mixat test | transliteration | 18.8 | 8.4 |
| Cohere Transcribe 2.0 Nano | Mixat test | transliteration | 19.4 | 8.4 |
| OpenAI gpt-transcribe (API) | Mixat test | transliteration | 19.6 | 8.5 |
| Cohere Transcribe Arabic 07-2026 | Mixat test | transliteration | 21.0 | 10.4 |
| Whisper large-v3 | Mixat test | transliteration | 26.1 | 12.5 |
| Whisper large-v3-turbo | Mixat test | transliteration | 27.1 | 13.1 |

<!-- results-v3:end -->

Rows on the heritage test set are results on synthetic speech that has not
been checked by a native speaker.

On Mixat test and Casablanca Emirati test the heritage column rests on 1
and 10 occurrences of a distinctive term, too few to compare models by. The
heritage test set is the one that measures heritage terms.

### Heritage terms, before and after

Version 0 wrote 134 of the 191 distinctive heritage terms said in the 156
clips of the heritage test set, scored on 12 December 2026. That is the
before number.

Stated on 12 December 2026, before any fine-tuned model was scored on the
heritage test set: the fine-tuned winner is scored on the same 156 clips,
and its result is shown here next to 134 of 191, whether it is higher or
lower. The heritage number is not part of the rule for keeping the
fine-tuned model, and the heritage test set is not used to choose between
training runs or checkpoints.

If the winner was trained on the heritage training set, this page says so
next to its number. That set shares no sentence and no voice with the
heritage test set, but it is synthetic speech from the same text to speech
service, so a gain would show that the model learned the terms from
synthetic voices, not that it hears them better from people.

The fine-tuned winner wrote 181 of the 191, scored on 13 December 2026 on
the same 156 clips. That is the after number. Its WER on the set is 4.4
against 9.9 for version 0, with 46 word errors in 1,053 words.

The winner was trained on the heritage training set. It trained on 432
synthetic clips: 144 sentences, each in three of ten text to speech voices
from Oman, Qatar, Kuwait, Bahrain and Saudi Arabia. Every distinctive term
of the glossary is in those sentences. The test set uses other sentences
and the two UAE voices. Both sets are synthetic speech from the same text
to speech service, and neither has been checked by a native speaker. So
the rise from 134 to 181 shows that the model learned to write these terms
when synthetic voices say them in new sentences. It does not show that it
hears them better from people.

The ten times the winner missed a term, by glossary id: `fareej` and
`hubara` twice each, and `bumaan`, `diyeen`, `insif-al-qaoud`,
`sir-bani-yas`, `talli` and `ghais` once each.

## Known limits

- The heritage test set is synthetic speech and has not been checked by a
  native speaker. See "Test sets" above for what it can and cannot show.
- The playback clips are chosen examples, not a sample of typical accuracy.
- The two base models for fine-tuning were chosen after their test set
  results were seen. See "What these results were used for".
- The fine-tuned model was trained on data from the same two collections
  as the two public test sets, and on synthetic heritage clips from the
  same text to speech service as the heritage test set. See "The result of
  the final test scoring" and "Heritage terms, before and after".
- The heritage gate of the selection rule was decided after the dev results
  of five runs were seen, and it changed which of them leads. It reads a
  dev slice that shares its voices with the heritage training clips. See
  "What these results were used for".
- A very faint sentence right before a loud one can be missed by the
  fine-tuned model. In a rehearsal on 12 December 2026, a trial checkpoint
  of the fine-tuned model wrote such a sentence wrongly or not at all, where
  version 0 wrote it correctly. The clips were read sentences over generated
  noise, not recordings of people, and the checkpoint was not the final
  model. The rehearsal and its numbers are in the description of pull
  request 32.
- Speech that is not louder than the background can lose its end or be
  dropped when it follows a pause of five seconds or more. Before the model
  hears a clip, the speech service shortens long stretches of steady
  background, and a voice at the level of the room noise or under it is cut
  with them. Tried on 12 December 2026 with real voices against version 0:
  with the speech 3 dB over the noise or louder nothing was lost, and at the
  level of the noise or under it the last words or the whole sentence could
  be lost. This holds for version 0 and for the fine-tuned model, from the day
  the cut is live. The details are in `services/asr/README.md`.
- The scores on this page come from runs on Colab. The live service runs
  the same model on other hardware and can write a word differently. On
  12 December 2026 live version 0 wrote one of six heritage test clips with
  one letter different from the Colab run, three times out of three, in the
  heritage term of that clip.

## Results under metric version 2

Version 2 changed only how heritage terms are counted. No table was
published under it, and its markers stay so that its table can still be
rebuilt.

<!-- results-v2:start -->

Metric version 2. WER and CER as in version 1. Heritage terms are counted only for verified glossary terms marked distinctive, so everyday words cannot flatter the score.

| Model | Test set | WER % | CER % | Distinctive heritage terms | Clips |
| --- | --- | --- | --- | --- | --- |
| No results yet | | | | | |

<!-- results-v2:end -->

## Playback clips

These Mixat test clips are played back in the app, in the people test and
in demonstrations. They are chosen examples where a general speech model
goes wrong and version 0 is right or close. They are not a sample of
typical accuracy: the tables above are. They were picked on 12 December
2026 by reading the saved bake-off transcripts of the 60 clips with the
widest gap among the 65 clips of 3 to 15 seconds in which one model had a
WER of 50 % or more and another of 15 % or less. From the day a clip is
listed here it never informs a training or tuning decision.

The clip name is the bake-off's. The row is the clip's position in the test
split of `sqrk/mixat-tri`, counted from 0. The two WER columns are for that
one clip, under metric version 1. Four clips are offered on the clip page of
the app and in the people test. The other six are kept for demonstrations.

| Clip | Row | Seconds | General model that goes wrong | Its WER % | Version 0 WER % | Where it is played |
| --- | --- | --- | --- | --- | --- | --- |
| `mixat_test-00564` | 564 | 11.8 | Cohere Transcribe Arabic 07-2026 | 64 | 0 | App and people test |
| `mixat_test-00565` | 565 | 11.7 | Cohere Transcribe Arabic 07-2026 | 71 | 5 | App and people test |
| `mixat_test-01490` | 1490 | 9.6 | Whisper large-v3-turbo | 53 | 11 | App and people test |
| `mixat_test-00767` | 767 | 10.4 | Whisper large-v3-turbo | 52 | 7 | App and people test |
| `mixat_test-00598` | 598 | 12.3 | Whisper large-v3 | 65 | 15 | Demonstrations |
| `mixat_test-00739` | 739 | 13.7 | Whisper large-v3 | 55 | 12 | Demonstrations |
| `mixat_test-01382` | 1382 | 11.0 | Whisper large-v3 | 100 | 5 | Demonstrations |
| `mixat_test-00757` | 757 | 12.2 | Whisper large-v3 | 91 | 15 | Demonstrations |
| `mixat_test-00455` | 455 | 11.7 | Cohere Transcribe Arabic 07-2026 | 50 | 5 | Demonstrations |
| `mixat_test-00636` | 636 | 9.7 | Whisper large-v3 | 70 | 15 | Demonstrations |

Ten more Mixat test clips are planned for the listener study on Thursday
17 December 2026. They are not chosen examples. They were drawn on
14 December 2026 by a fixed rule that reads no model output, from the 535
test clips that Mixat labels Arabic, that last 6 to 15 seconds, that have at
least 15 words in the reference and that are not one of the 16 clips chosen
before. All ten come from one podcast. The rule and the draw are in
`apps/web/lib/study/README.md` and `apps/web/lib/study/draw.json`. From the
day they were drawn they never inform a training or tuning decision.

They are pending. Parth chooses what Rawi is compared with in the study,
and one of his choices plays the ten clips above instead of these. These
clips are played only if he keeps them, and their audio goes into the clip
store only after his yes. If they are not played, they move to the table of
clips that are not played.

| Clip | Row | Seconds | Where it is played |
| --- | --- | --- | --- |
| `mixat_test-01191` | 1191 | 13.8 | Listener study, pending Parth's choice |
| `mixat_test-00017` | 17 | 12.3 | Listener study, pending Parth's choice |
| `mixat_test-00163` | 163 | 10.9 | Listener study, pending Parth's choice |
| `mixat_test-01370` | 1370 | 10.9 | Listener study, pending Parth's choice |
| `mixat_test-00164` | 164 | 10.5 | Listener study, pending Parth's choice |
| `mixat_test-00137` | 137 | 14.4 | Listener study, pending Parth's choice |
| `mixat_test-00668` | 668 | 12.5 | Listener study, pending Parth's choice |
| `mixat_test-00994` | 994 | 14.6 | Listener study, pending Parth's choice |
| `mixat_test-00943` | 943 | 15.0 | Listener study, pending Parth's choice |
| `mixat_test-00087` | 87 | 11.3 | Listener study, pending Parth's choice |

The Mixat test clips below were chosen or drawn at some point and are not
played. They never inform a training or tuning decision either:

| Clip | Row | Why it is not played |
| --- | --- | --- |
| `mixat_test-01558` | 1558 | Chosen on 12 December 2026, then dropped the same day: the recording may be cut off at its start and end. |
| `mixat_test-00589` | 589 | Chosen on 12 December 2026, then dropped the same day: the recording may be cut off at its end. |
| `mixat_test-00225` | 225 | A reserve that was not used: the recording may be cut off at its start and end. |
| `mixat_test-00955` | 955 | Shown on the clip page until 12 December 2026. |
| `mixat_test-01314` | 1314 | Shown on the clip page until 12 December 2026. |
| `mixat_test-01035` | 1035 | Shown on the clip page until 12 December 2026. |
| `mixat_test-01006` | 1006 | Drawn for the listener study on 14 December 2026 and passed over: the loudness check says the recording is cut off at its end. |
| `mixat_test-01286` | 1286 | Drawn for the listener study on 14 December 2026 and passed over: the loudness check says the recording is cut off at its start. |
| `mixat_test-00870` | 870 | First reserve of the listener study, drawn on 14 December 2026. Played only if a study clip has to be replaced. |
| `mixat_test-01214` | 1214 | Second reserve of the listener study, drawn on 14 December 2026. Played only if a study clip has to be replaced. |

One clip of synthetic speech is offered on the clip page as well. It joins
three clips of the heritage test set end to end, with nothing else changed:

| Clip | Voice | Heritage term |
| --- | --- | --- |
| `ht-111__ar-AE-FatimaNeural` | Fatima | bisht |
| `ht-152__ar-AE-HamdanNeural` | Hamdan | saloona |
| `ht-135__ar-AE-FatimaNeural` | Fatima | kanaad |

They were chosen on 12 December 2026 because version 0 wrote the whole
sentence right in each, so the heritage terms can be shown and tapped. They
are chosen examples too, not a sample of typical accuracy: over the whole
heritage test set version 0 wrote 134 of 191 distinctive terms. They are
synthetic speech that has not been checked by a native speaker, and they
stay out of the training data like every clip of the heritage test set.

## Raw transcripts

The bake-off keeps every reference and model output for later analysis.
They are saved to Google Drive by the notebook, in `MyDrive/rawi/bakeoff`,
one `transcripts.jsonl` file per model and test set. They are not stored in
git. Each folder also holds a `run.json` file naming the model, and the exact
revision of a fine-tuned checkpoint, that its transcripts came from. A model
is refused if the folder it would use holds another model's transcripts.

The table of a metric version can be rebuilt from the transcripts at any
time, without running a model again. This writes the version 3 table:

```bash
cd ml/scripts
python -m rawi_bakeoff report --results-dir <results folder> --metric-version 3 --benchmark-md ../../docs/benchmark.md
```
