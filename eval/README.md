# rawi-eval

Arabic text normaliser and the three benchmark metrics: word error rate (WER),
character error rate (CER) and heritage term accuracy.

```python
from rawi_eval import evaluate, load_glossary

terms = load_glossary("packages/glossary/glossary.json")
result = evaluate(references, hypotheses, terms)
print(result.wer.rate, result.cer.rate, result.heritage.accuracy)
```

Every metric normalises both sides first. The normalisation steps are listed
at the top of `src/rawi_eval/normalise.py`, and the exact definition of
heritage term accuracy is at the top of `src/rawi_eval/heritage.py`.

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
