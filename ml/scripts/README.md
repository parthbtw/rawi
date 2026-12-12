# ml/scripts

Python scripts that the Colab notebooks launch.

## rawi_bakeoff

Scores speech models, unchanged, on the Emirati test sets. Run it from this
folder, with the `rawi_eval` package installed.

```bash
# Run a few clips through one model and print reference against output
python -m rawi_bakeoff quick-look --results-dir <folder>

# Score every candidate on both test sets
python -m rawi_bakeoff run --results-dir <folder>

# Only some models or test sets, or only the first clips
python -m rawi_bakeoff run --results-dir <folder> \
    --models whisper-large-v3,cohere-transcribe-2 --datasets mixat_test --limit 50

# Rebuild scores and the results table from the saved transcripts
python -m rawi_bakeoff report --results-dir <folder> --benchmark-md ../../docs/benchmark.md

# Score the unchanged bake-off winner on the heritage test set
python -m rawi_bakeoff run --results-dir <folder> --models cohere-transcribe-2 \
    --datasets heritage_test --heritage-audio <heritage audio folder>

# Score a fine-tuned checkpoint, under a run key that holds its revision
python -m rawi_bakeoff run --results-dir <folder> --datasets heritage_test \
    --heritage-audio <heritage audio folder> \
    --checkpoint-repo <owner/name> --checkpoint-revision <full commit id> \
    --checkpoint-kind cohere_asr_v2 --checkpoint-label "Rawi fine-tuned"

# The one final test scoring of the frozen winner on the public test splits
python -m rawi_bakeoff run --results-dir <folder> \
    --datasets mixat_test,casablanca_uae_test --final-test-scoring \
    --checkpoint-repo <owner/name> --checkpoint-revision <full commit id> \
    --checkpoint-kind cohere_asr_v2 --checkpoint-label "Rawi fine-tuned"

# Dry run with built-in sample clips and a fake model: no GPU, network or keys
python -m rawi_bakeoff run --results-dir <folder> --models fake --datasets sample

# List the shortest heritage clips where each scored model wrote every
# distinctive term right. These are safe to offer as sample clips in the app
python -m rawi_bakeoff term-hits --results-dir <folder>

# Look closer at saved transcripts, without running a model: the effect of a
# standalone "and", demo clip candidates and the saved scores, in one file
python -m rawi_bakeoff analyse --results-dir <folder>
```

How it behaves:

- A transcript is saved the moment a clip is done. Stopping and starting
  again never repeats a saved clip.
- A model that fails to load, or has no key, is reported and skipped. The
  rest still run.
- A clip that fails is saved as failed, counts as an empty transcript in the
  scores, and is tried again on the next run.
- A model that fails 8 clips in a row is stopped and reported as failed,
  with the error. A model with no transcript at all is left out of the
  results table. API errors that
  cannot succeed on a second try (a bad request, a bad key, no permission,
  no such model) are not retried.
- Scores always come from the saved transcripts, so `report` can redo them
  under a newer metric version without running a model.

Results are never confused between models:

- Every model saves its transcripts in a folder named by its run key. Each
  folder holds a `run.json` file that names the model and its revision, and
  every saved transcript names them too.
- A fine-tuned checkpoint is named by its Hugging Face repo and the full 40
  character commit ID of its weights. A branch name such as `main` is
  refused. Its run key is `ft--<owner>--<name>--<first 12 characters of the
  commit ID>`, so two revisions of one repo are two runs.
  A dry run of a checkpoint, with `--checkpoint-kind fake`, gets
  `--dry-run` at the end of its key and "dry run" in its label, so its
  made-up outputs are never taken for the checkpoint's.
- A model is refused, not skipped, when the folder it would use holds
  transcripts made by another model or revision. Nothing is run or scored
  then. `report` refuses such a folder as well.
- The checkpoint repo must hold the whole model with its processor files,
  not only an adapter. `--checkpoint-kind` is `cohere_asr_v2` for a
  checkpoint of Cohere Transcribe 2.0, `whisper` for a checkpoint of
  Whisper, and `cohere_asr` for a checkpoint of Cohere Transcribe Arabic.

The public test splits are scored once for a fine-tuned checkpoint:

- A fine-tuned checkpoint is refused on the Mixat test split and the
  Casablanca Emirati test split unless `--final-test-scoring` is given.
  Nothing is loaded or saved then. The bake-off models and
  `--datasets heritage_test` need no switch.
- `--final-test-scoring` is for the one frozen winner, after Parth has
  confirmed the freeze. It takes exactly one checkpoint. Once one
  checkpoint has a results folder on a public test split, any other
  checkpoint is refused there. The same checkpoint can be run again to
  carry on after a disconnect.
- In Colab this is the last section of `ml/notebooks/score.ipynb`, which is
  switched off until `FINAL_TEST_SCORING` is set to `True`.

Scores carry a metric version:

- The versions are defined in `eval/src/rawi_eval/versions.py`. Version 1
  is the original bake-off metric. Version 2 counts heritage terms only for
  verified distinctive glossary terms and reports them as matched of total.
  Version 3 also joins a standalone "and" to the word after it before WER
  and CER are computed, in references and model output alike.
- A version that changes the text it compares, as version 3 does, also
  saves the plain WER and CER of version 1 in its score file, under
  `plain`, and its table shows the plain WER next to its own.
- `run` and `report` use the newest version unless `--metric-version` says
  otherwise. Every score file and every results table names its version.
- Version 1 keeps the file names of the first bake-off, `scores.json` and
  `benchmark_results.md`. A later version N writes `scores.vN.json` and
  `benchmark_results.vN.md`, and its table in `docs/benchmark.md` sits
  between markers of its own. Scoring under new rules never replaces a
  published number.
- A version 1 score file is kept as first saved for as long as the
  transcripts behind it are the same, even when the glossary changes.
- `report --metric-version 1` never writes into `docs/benchmark.md`. The
  version 1 table there is the published bake-off table, written by hand
  with the Gemini row that no score file holds.

The heritage test set:

- `--datasets heritage_test` scores the synthetic heritage test set. Its
  sentences are the frozen manifest in `ml/heritage` and its audio is in the
  folder named by `--heritage-audio`, which the heritage notebook fills.
- It is never part of `--datasets all`, and every clip must be present
  before a model is loaded.
- The test tones a dry run saves are refused for any model but the fake
  one, so a score on tones is never read as a score on speech.
- It is synthetic speech that has not been checked by a native speaker, and
  its label says so in every table.

| Module | What it does |
| --- | --- |
| `config.py` | The test sets and candidate models, with their checked IDs, and the run key of a fine-tuned checkpoint. |
| `data.py` | Loads a test set as clips. Also holds the built-in sample and the heritage test set loader. |
| `audio.py` | Converts every clip to 16 kHz mono, the same for every model. |
| `transcribers.py` | One wrapper per model family. |
| `runner.py` | The loop: transcribe what is missing, save, then score. |
| `scoring.py` | Scores saved transcripts with `rawi_eval`. |
| `report.py` | Builds the results table and the side by side view. |
| `samples.py` | Lists clips where a model wrote every distinctive heritage term right. |
| `store.py` | The layout of the results folder, and the check that a folder belongs to one model and revision. |
| `cli.py` | The commands above. |

Secrets are read from environment variables: `HF_TOKEN`, `OPENAI_API_KEY`
and `GEMINI_API_KEY`. The notebook sets them from Colab's secrets panel.

## rawi_heritage

Checks and voices the synthetic heritage set in `ml/heritage`. The steps and
the rules of the set are in `ml/heritage/README.md`.

```bash
python -m rawi_heritage check
python -m rawi_heritage generate --out <folder>
python -m rawi_heritage generate --out <folder> --provider fake --limit 3
```
