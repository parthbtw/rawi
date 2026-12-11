# Benchmark

How well each speech model transcribes Emirati Arabic. The bake-off scripts
in `ml/scripts` write the results table below. Do not edit the table by hand.

## Test sets

| Test set | Source | Use |
| --- | --- | --- |
| Mixat test | Mixat, from MBZUAI. The test split is in `sqrk/mixat-tri` on Hugging Face, split `test`, 1,585 clips | For models, scoring only. Never used to train, tune or choose a model. |
| Casablanca Emirati test | `UBC-NLP/Casablanca` on Hugging Face, config `UAE`, split `test`, 813 clips | For models, scoring only. Never used to train, tune or choose a model. |

A few chosen test clips are also played back in the app and in the people
test. A clip chosen for playback never informs a training or tuning
decision.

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

## Results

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
  are in Arabic letters. Those rows are in the saved score files and are
  added here when the score files are exported.

## What these results were used for

Parth chose the two base models for fine-tuning, Cohere Transcribe 2.0 and
Whisper large-v3, after seeing the table above. That choice was therefore
made with knowledge of test set results, and it is stated here so a reader
can weigh it. Nothing else is chosen from the test sets. Which of the two
becomes the final model, and which checkpoint, is decided only on dev
slices held out from the training data, by a rule written down before the
first training run.

The numbers above are also the baseline that the fine-tuned model is
compared against, on the same test sets and with the same metric.

## Raw transcripts

The bake-off keeps every reference and model output for later analysis.
They are saved to Google Drive by the notebook, in `MyDrive/rawi/bakeoff`,
one `transcripts.jsonl` file per model and test set. They are not stored in
git. The table above can be rebuilt from them at any time, for example after
the glossary gains terms, without running a model again:

```bash
cd ml/scripts
python -m rawi_bakeoff report --results-dir <results folder> --benchmark-md ../../docs/benchmark.md
```
