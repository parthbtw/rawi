# Benchmark

How well each speech model transcribes Emirati Arabic. The bake-off scripts
in `ml/scripts` write the results table below. Do not edit the table by hand.

## Test sets

| Test set | Source | Use |
| --- | --- | --- |
| Mixat test | Mixat, from MBZUAI. The test split is in `sqrk/mixat-tri` on Hugging Face, split `test`, 1,585 clips | Scored only. Never used for training or tuning. |
| Casablanca Emirati test | `UBC-NLP/Casablanca` on Hugging Face, config `UAE`, split `test`, 813 clips | Scored only. Never used for training or tuning. |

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

Each row is one model on one test set. WER, CER and heritage term accuracy
are percentages with one decimal place. Clips is the number of clips scored.
Terms is the number of glossary term occurrences in the references.

<!-- results:start -->

| Model | Test set | WER % | CER % | Heritage term accuracy % | Clips | Terms |
| --- | --- | --- | --- | --- | --- | --- |
| No results yet | | | | | | |

<!-- results:end -->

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
