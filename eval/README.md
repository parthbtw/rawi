# rawi-eval

Arabic text normaliser and the three benchmark metrics: word error rate (WER),
character error rate (CER) and heritage term accuracy.

```python
from rawi_eval import evaluate, load_glossary

terms = load_glossary("packages/glossary/glossary.json")
result = evaluate(references, hypotheses, terms, metric_version=3)
print(result.wer.rate, result.cer.rate)
print(result.heritage.matched, "of", result.heritage.total)
```

Every metric normalises both sides first. The normalisation steps are listed
at the top of `src/rawi_eval/normalise.py`, and the exact definition of
heritage term accuracy is at the top of `src/rawi_eval/heritage.py`.

## Metric versions

A score is only comparable with a score made under the same rules, so the
rules carry a version number. `evaluate` must be told which one to use, and
its result carries the number. The versions are defined in
`src/rawi_eval/versions.py`.

| Version | Rules |
| --- | --- |
| 1 | The original bake-off metric. WER and CER over normalised text. Heritage term accuracy counts every glossary term. |
| 2 | WER and CER as in version 1. Heritage terms are counted only for verified glossary terms marked distinctive, so everyday words such as the words for dates or majlis cannot flatter the score. |
| 3 | Heritage terms as in version 2. WER and CER are computed after a standalone "and" (the letter waw as a word of its own) is joined to the word that follows it, in references and model output alike. Some references write it apart and most models attach it, and both spellings say the same thing. A dropped or added "and" is still an error. |

A change to the scoring rules is always a new version. An old version is
never edited, so a published number can be reproduced.

## Run the tests

```bash
cd eval
uv sync
uv run pytest
```

## Install on Colab

```bash
pip install ./eval
```
