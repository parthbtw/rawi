# ml/notebooks

## bakeoff.ipynb

Scores speech models, unchanged, on the Mixat test split and the Casablanca
Emirati test split, and saves everything to Google Drive. Nothing in it
trains or tunes a model.

### One time setup

1. Get access to the gated Cohere model. Log in to Hugging Face, open
   https://huggingface.co/CohereLabs/cohere-transcribe-arabic-07-2026 and
   press the button that agrees to the terms. Access is granted at once.
2. Create a Hugging Face token. Open https://huggingface.co/settings/tokens,
   press "Create new token", choose the type "Read", give it a name and
   create it. Copy the token.
3. Skip this step now that the Rawi repo is public. A `GITHUB_TOKEN`
   secret that is already stored does no harm. The step was: open
   https://github.com/settings/personal-access-tokens, press "Generate new
   token" and fill in:
   - Token name: `rawi-colab-read`
   - Repository access: "Only select repositories", then pick `parthbtw/rawi`
   - Permissions, Repository permissions, Contents: "Read-only"

   Generate the token and copy it.
4. Create an OpenAI key at https://platform.openai.com/api-keys. The account
   needs a few dollars of credit.
5. Optional: create a Gemini key at https://aistudio.google.com/apikey.
   Without it the Gemini baseline is skipped.
6. Open the notebook in Colab. Go to https://colab.research.google.com, choose
   File, then Open notebook, then the GitHub tab. Tick "Include private
   repos" and approve the GitHub window. Choose the repository
   `parthbtw/rawi` and the branch `main`, then click
   `ml/notebooks/bakeoff.ipynb`.
7. Add the secrets. Click the key icon in the left sidebar of Colab. For each
   row below press "Add new secret", type the name exactly, paste the value
   and switch on "Notebook access".

   | Name | Value |
   | --- | --- |
   | `HF_TOKEN` | The Hugging Face token from step 2 |
   | `GITHUB_TOKEN` | The GitHub token from step 3 |
   | `OPENAI_API_KEY` | The OpenAI key from step 4 |
   | `GEMINI_API_KEY` | The Gemini key from step 5, if you made one |

   Colab remembers secrets for your Google account, so this is done once.

### Every run

1. In the Colab menu choose Runtime, then Change runtime type. Pick a GPU and
   save. Any GPU works, because every model fits in 16 GB.
2. Choose Runtime, then Run all.
3. Colab asks for access to Google Drive. Allow it.
4. Look at the "My first look" table. It shows 5 clips: what was said, next
   to what OpenAI's model wrote.
5. Leave the tab open until the last cell shows the results table.

Results are in Google Drive, in the folder `MyDrive/rawi/bakeoff`:

- `benchmark.md` is `docs/benchmark.md` with the results table filled in.
- `benchmark_results.md` is the results table of the first bake-off alone,
  made under metric version 1. A run from now on scores under the newest
  metric version and writes `benchmark_results.v3.md` next to it. The
  version 1 files are left as they are.
- `<test set>/<model>/transcripts.jsonl` holds every reference and model
  output.
- `<test set>/<model>/scores.json` holds the full scores of one model on one
  test set under metric version 1, and `scores.v3.json` the scores under
  metric version 3.
- `<test set>/<model>/run.json` names the model the transcripts came from.

### If something goes wrong

- Colab disconnected: choose Runtime, then Run all again. Clips that are
  already saved are not run again, and models that are finished are skipped.
- A model is reported as "skipped, key missing": add its secret and run all
  again.
- A model is reported as "failed": the other models still finish, and the
  line shows the error. A model that fails 8 clips in a row is stopped at
  once, so a wrong key costs seconds, not hours. Fix the cause, then run all
  again to retry only what failed.

## analysis.ipynb

Looks closer at the transcripts the bake-off saved to Google Drive. It runs
no model, so it needs no GPU and no secret, and takes a few minutes. It
answers four questions:

- How much does each model's score change when a standalone word for "and"
  is joined to the next word, in the reference and the model output alike?
- Which short Mixat test clips show one model clearly wrong while another is
  close? These are candidates for playback in the app and in the people
  test. They are never used to train, tune or choose a model.
- What are the saved scores of every run?
- Do some test clips hold more speech than their reference? Each model's
  word errors are split into substitutions, deletions and insertions, and
  clips where every model wrote at least three more words than the
  reference are counted and listed. Nothing is rescored or removed.

### Steps

1. Go to https://colab.research.google.com, choose File, then Open notebook,
   then the GitHub tab. Type `parthbtw/rawi`, pick the branch `main` and
   click `ml/notebooks/analysis.ipynb`.
2. Choose Runtime, then Run all. If Colab warns that the notebook was not
   authored by Google, choose "Run anyway".
3. Colab asks for access to Google Drive. Allow it, with the same Google
   account that holds `MyDrive/rawi/bakeoff`.
4. Wait for the last cell. The browser then downloads one file,
   `rawi_analysis.json`. If the browser asks whether to allow the download,
   allow it. The same file is saved to Google Drive in
   `MyDrive/rawi/bakeoff/analysis`.
5. Upload `rawi_analysis.json` to the project thread.

The file holds scores and the text of test clips. It holds no audio and no
key.

The same analysis can be run on any results folder from a terminal:

```bash
cd ml/scripts
python -m rawi_bakeoff analyse --results-dir <results folder>
```

## heritage.ipynb

Voices the synthetic heritage set with text to speech and saves the audio to
Google Drive, in `MyDrive/rawi/heritage`. It needs no GPU. It needs two
secrets, `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`. The one time Azure
setup and the steps to run it are in `ml/heritage/README.md`.

## score.ipynb

Scores one model on the heritage test set and shows the results table under
the newest metric version. The first run scores version 0, which is Cohere
Transcribe 2.0 unchanged. A later run scores the frozen fine-tuned
checkpoint on the same clips. Nothing in it trains or tunes a model.

The heritage test set is synthetic speech that has not been checked by a
native speaker. The table says so.

### Steps for version 0

1. Run `heritage.ipynb` to the end first. This notebook reads the audio it
   saved in `MyDrive/rawi/heritage`.
2. Go to https://colab.research.google.com, choose File, then Open notebook,
   then the GitHub tab. Type `parthbtw/rawi`, pick the branch `main` and
   click `ml/notebooks/score.ipynb`.
3. Check the secret. Click the key icon in the left sidebar. `HF_TOKEN`
   from the bake-off must be there with "Notebook access" switched on.
4. Choose Runtime, then Change runtime type. Pick a GPU and save.
5. Choose Runtime, then Run all. Allow Google Drive when Colab asks.
6. Wait for the last cell. The cell before it shows the results table,
   and the browser downloads `benchmark_results.v3.md`. Upload that file to
   the project thread.
7. The last cell lists the shortest clips in which the model wrote every
   distinctive heritage term right. Copy that list into the project thread
   too. A clip from it is safe to use as a sample in the app, because its
   heritage term can be tapped.

### Steps for a fine-tuned checkpoint

1. Find the commit ID of the weights. Open the checkpoint's repo on
   https://huggingface.co, click "Files and versions", then the history
   link on the right, which is labelled with the number of commits. Each
   line has a short ID with a copy button next to it. The copy button gives
   the full 40 character ID.
2. In the notebook cell under "My model", set `CHECKPOINT_REPO` to the repo,
   written as `owner/name`, and `CHECKPOINT_REVISION` to the full commit ID.
   Set `CHECKPOINT_KIND` to `cohere_asr_v2` for a checkpoint of Cohere
   Transcribe 2.0, or `whisper` for a checkpoint of Whisper. If one of the
   three lines is left empty, the cell stops and names the empty line.
3. The `HF_TOKEN` secret must be able to read the checkpoint repo. A token
   of type "Read" on the account that owns the repo is enough.
4. Leave `DATASETS` as `"heritage_test"`. The notebook refuses a
   fine-tuned checkpoint on the two public test splits in this cell.
5. Choose Runtime, then Run all.

The checkpoint gets a results folder of its own, named after its repo and
commit ID. If a folder holds transcripts of another model or revision, the
run is refused with a message and nothing is scored.

### The one final test scoring

The last section of the notebook scores the frozen fine-tuned winner on the
Mixat test split and the Casablanca Emirati test split. It is switched off
and does nothing in an ordinary run. It runs once in the whole project,
after Parth has confirmed that the winner is frozen. A checkpoint is never
chosen or changed by a score from this notebook.

1. Confirm in the project that the winner is frozen, and note its repo and
   full commit ID.
2. In the cell under "My model", set `CHECKPOINT_REPO`, `CHECKPOINT_REVISION`
   and `CHECKPOINT_KIND` for the frozen winner, as in the steps above.
3. In the last code cell, change `FINAL_TEST_SCORING = False` to
   `FINAL_TEST_SCORING = True`.
4. Choose Runtime, then Run all. The last cell prints the results table
   with the baseline rows and the fine-tuned rows under the same metric
   version.
5. If Colab disconnects, run all again. The same checkpoint carries on from
   its saved clips. A second, different checkpoint is refused, because the
   final scoring was already done.

## train.ipynb

Fine-tunes Cohere Transcribe 2.0 and Whisper large-v3 on Emirati Arabic. The
notebook only launches the scripts in `ml/train`. It has the early check,
which is run once before any long training run, and then the full runs, the
selection and the push of the winner.

The early check does one weight update for each base model, saves a
checkpoint to Google Drive, resumes from it, measures speed and memory, and
pushes the result to the private scratch repo. It never loads a test split.

### One time setup

1. Create the scratch token. Log in to Hugging Face and open this link:
   https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=rawi-train-scratch&repos=model:parthbtw/rawi-emirati-asr-scratch&repoPermissions=repo.write

   The form is filled in already. Check that the only repository listed is
   `parthbtw/rawi-emirati-asr-scratch` and that write access is ticked for
   it. Press "Create token" and copy the token.
2. Open the notebook in Colab. Go to https://colab.research.google.com, choose
   File, then Open notebook, then the GitHub tab. Type `parthbtw/rawi`, press
   Enter, keep the branch `main` and click `ml/notebooks/train.ipynb`.
3. Add the secrets. Click the key icon in the left sidebar of Colab. For each
   row below press "Add new secret", type the name exactly, paste the value
   and switch on "Notebook access".

   | Name | Value |
   | --- | --- |
   | `HF_TOKEN` | Your Hugging Face read token, the one the bake-off uses |
   | `HF_TOKEN_SCRATCH` | The scratch token from step 1 |

4. Pick the GPU. In the Colab menu choose Runtime, then Change runtime type.
   Pick the GPU shown as G4 (the RTX PRO 6000 with 96 GB of memory) and
   save. The cell under "My setup" prints the GPU and its memory.
5. Check Google Drive has room. The early check writes one resume checkpoint
   per model: about 26 GB for Cohere Transcribe 2.0, then about 19 GB for
   Whisper large-v3. Each is deleted when the next one is written, so 60 GB
   free is enough.

### Run the early check

1. Run the code cells one at a time, from the top: the cell under "My
   secrets", the cell under "My setup", then the cell under "My early
   check". To run a cell, click it and press the play button on its left.
2. After the first cell, check that both lines say `set`.
3. During the second cell Colab asks for access to Google Drive. Allow it.
   The cell ends by printing the GPU. It must show about 96 GB.
4. The third cell takes about 20 to 30 minutes. A token or library problem
   shows in the first minutes. The rest is mostly downloading the two models
   and writing their large checkpoints to Google Drive.
5. When it ends, copy everything from the line
   `===== RAWI EARLY CHECK REPORT: COPY FROM HERE =====` to the line
   `===== END OF REPORT =====` and paste it into the fine-tuning thread. The
   same report is saved in Google Drive as
   `MyDrive/rawi/train/early-check/early_check_report.json`.

The report holds no secret. It lists library versions, the GPU, free Drive
space, and for each model the loss of both updates, the checkpoint size, the
peak GPU memory, the time per step and the revision that was pushed.

### Run the full training

Do this after the early check has passed and its report has been read.

1. Check Google Drive has room: about 80 GB free. While a run is going it
   holds two resume checkpoints (26 GB each for Cohere Transcribe 2.0, 19 GB
   each for Whisper large-v3) and two best checkpoints (9 GB or 6 GB each).
   A finished run keeps one best checkpoint only.
2. Open `ml/notebooks/train.ipynb` in Colab and pick the G4 GPU, as in the
   one time setup above.
3. Run the cell under "My secrets", then the cell under "My setup". The
   early check does not have to be run again.
4. Run the cell under "My data". The first time it downloads about 2 GB and
   takes about ten minutes. It prints how many clips are trained on, how many
   are dev clips and how many were left out. It also reads the heritage
   training clips that `heritage.ipynb` saved in
   `MyDrive/rawi/heritage/train` and should print
   `522 clips: 432 train clips` and `90 dev clips of 30 held out sentences`.
   If it stops with a message about that folder, the message says what is
   wrong. Run `heritage.ipynb` again, which only voices what is missing,
   then this cell again.
5. Run the cell under "My training runs". It trains the runs listed in
   `RUNS` one after the other: five runs of Cohere Transcribe 2.0 with the
   pauses switch on. The second run is the first one with the heritage
   clips added. On the G4 the first runs, without pauses, took about 9
   minutes for Cohere Transcribe 2.0 and about 17 minutes for Whisper
   large-v3 at 4 epochs, dev scoring and best checkpoints included. With
   pauses on a run hears more audio and is expected to take up to twice as
   long. That figure is an estimate until the first such run is timed. Add a
   few minutes per run for loading the model and for the push to the scratch
   repo. A run with 8 epochs takes about twice as long as one with 4.
   Leave the browser tab open. Lines that start with `dev at step` show the
   dev WER and CER as the run goes. Lines that start with `pause check at
   step` show the three numbers of the pause check. Lines that start with
   `heritage dev at step` show the heritage dev slice: its WER and how many
   of its 108 distinctive heritage terms were written correctly. Inside a
   run that line is a report and decides nothing. The selection reads it
   for the heritage gate. A line that says a step
   failed the pause gate means that step is not a candidate, and training
   carries on.
6. If Colab disconnects, reconnect, run "My secrets", "My setup" and "My
   data" again, then "My training runs" again. A finished run is skipped. A
   run that was cut off carries on from its last checkpoint and loses at
   most about 25 minutes.
7. Run the cell under "My selection". It prints a table of dev scores: each
   base unchanged, then the best checkpoint of every run, and names the
   winner by the rule in `ml/train/SELECTION.md`. For each dev slice the
   table shows three numbers: WER (the joined WER the rule reads), plain
   (the WER of the first runs, for comparison only) and CER. Then come the
   two heritage dev columns: the WER on the 90 held out heritage clips and
   the distinctive terms written correctly, for example `95/108`. Since
   13 December 2026 the terms are the heritage gate: a checkpoint is a
   candidate only if it wrote at least as many of them correctly as the
   unchanged model in the first row of its base, 63 of 108 for Cohere
   Transcribe 2.0. The
   terms also decide a near tie: when the best checkpoints of two or more runs
   are within 0.5 points of the best selection score, the one with the most
   terms right wins. Outside that margin the selection score alone decides.
   Under the table a line that starts with `Near tie rule:` says which of
   the two happened and lists the runs that were that close. Compare the
   run that has `heritage-on` in its name with the same run without it. A
   run made before the heritage switch shows a dash there. The last
   columns are the pause check: the WER of quiet speech after a wait, the
   WER of loud speech after a wait, the words written on 12 clips with no
   speech, and the verdict of the two gates. It says `passed` only when
   the checkpoint passed the pause gate and the heritage gate. Otherwise
   it says what failed, for example `failed: heritage terms 55, unchanged
   model 63`. Only a checkpoint that passed both is a candidate. The two
   runs of 11 December have
   no pause check, so the table shows "no pause check" for them. If no
   checkpoint passes, the cell says "No winner yet" and that is a result,
   not an error. Copy the table into the fine-tuning thread. It holds dev
   numbers only.

To try another setting, add a line to `RUNS` in the cell under "My training
runs" and run that cell and "My selection" again. The cell lists five runs
with the pauses switch on: 4 epochs, the same with heritage on, 8 epochs, a
learning rate of 5e-6 and festival noise switched on. Two more are there as comments: Casablanca
switched off, and Whisper large-v3 with pauses. Remove the `#` in front of
a line to use it. Runs that are finished are not repeated.

A line with `"pauses": "on"` trains with waits, quieter speech and clips
with no speech, so the model learns to write nothing when nobody speaks. Its
folder name has `--pauses-on` after the epochs.

A line with `"heritage": "on"` also trains on the 432 synthetic heritage
training clips. Its folder name has `--heritage-on` after `--pauses-on`.
The clips are text to speech in a fairly standard accent and were not
checked by a native speaker, so the fair reading is always against the same
run without them.

A line may carry `"learning_rate": 5e-6` (or another number). Without it a
base trains at its usual rate of 1e-5. A run with another rate gets the rate
at the end of its folder name, for example `...--epochs-4--lr-5e-06`, so it
never writes into the folder of a run at the usual rate.

### Push the winner

Do this once, when the runs are finished and the winner should be frozen.

This step trains nothing, so it does not need the G4. It loads the
winning checkpoint (8.6 GB of weights), rewrites it in half precision
(4.3 GB) and scores the 463 dev clips with it once. The L4 runtime is
the one to pick: the rewrite needs about 13 GB of system memory for a
moment, which is about all a standard T4 runtime has. This step had not
been run on a small GPU when this was written, on 13 December 2026. In
a new Colab session run "My secrets", "My setup", "My data" and "My
selection" first, because the dev clip stores are rebuilt on the Colab
disk. "My training runs" is not run again.

1. Create the winner token. Log in to Hugging Face and open this link:
   https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=rawi-train-winner&repos=model:parthbtw/rawi-emirati-asr&repoPermissions=repo.write

   Check that the only repository listed is `parthbtw/rawi-emirati-asr` and
   that write access is ticked for it. Press "Create token" and copy it.
2. In Colab click the key icon, press "Add new secret", name it
   `HF_TOKEN_WINNER`, paste the token and switch on "Notebook access".
3. In the cell under "My winner" change `PUSH_WINNER = False` to
   `PUSH_WINNER = True` and run the cell. It takes about ten minutes.
4. Copy everything from the line `===== RAWI WINNER: COPY FROM HERE =====`
   to the line `===== END OF WINNER =====` and paste it into the fine-tuning
   thread. It holds the repo, the full revision and the dev scores, and no
   secret.
5. Set `PUSH_WINNER` back to `False`.

The final test scoring is not in this notebook. It is done once, in
`ml/notebooks/score.ipynb`, with the repo and revision from step 4.

### If something goes wrong

- `HF_TOKEN_SCRATCH: missing`: add the secret and switch on "Notebook
  access", then run the first cell again.
- "The HF_TOKEN_SCRATCH token can also write to parthbtw/rawi-emirati-asr":
  the token is too wide. Delete it at https://huggingface.co/settings/tokens
  and create it again with the link in step 1.
- One model shows `FAILED`: the other model still ran. Copy the report anyway
  and send it. The error is inside it.
- Colab disconnected during the early check: run the three cells again. The
  early check starts from the beginning, which is what it is for.
- Colab disconnected during a full run: see step 6 of "Run the full
  training". Nothing has to be deleted by hand.
- "has ... GB free and a checkpoint needs about ... GB": Google Drive is
  full. Free up space in Drive, empty the Drive bin, and run the cell again.
  The run resumes.
- "is public. Nothing was pushed" or "not confirmed to be private": the
  scripts refuse to push to a repo that is not private. Check on
  huggingface.co that the repo is private and that `HF_TOKEN` is set.
- "belongs to another revision" or "rows, ... were expected" in "My data":
  the dataset on Hugging Face no longer matches the committed lists. Stop
  and send the message to the fine-tuning thread.
- Google Drive stops accepting files in the middle of a day: Google
  documents a limit of 750 GB of uploads per user in 24 hours for Workspace
  accounts, and does not say whether personal accounts have the same limit.
  A full run of 4 epochs wrote about 50 GB (one best checkpoint of 9 GB or
  6 GB each time the dev score improved), so the limit is far away unless
  many long runs are made in one day. Wait a day, then run the cell again.
  The run resumes.
- To run from a branch that is not merged yet: in step 2 of the setup pick
  that branch in Colab, and in the cell under "My setup" change
  `REPO_REF = "main"` to the branch name before running it.
