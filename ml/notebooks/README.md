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
3. Create a GitHub token, because the Rawi repo is private. Open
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
- `benchmark_results.md` is the results table alone.
- `<test set>/<model>/transcripts.jsonl` holds every reference and model
  output.
- `<test set>/<model>/scores.json` holds the full scores of one model on one
  test set.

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
   are dev clips and how many were left out.
5. Run the cell under "My training runs". It trains the two base models one
   after the other, 4 epochs each. Expect about 1 to 2 hours per model. This
   is an estimate: the early check report gives the measured time per step
   and per checkpoint, and the estimate here is corrected from it.
   Leave the browser tab open. Lines that start with `dev at step` show the
   dev WER and CER as the run goes.
6. If Colab disconnects, reconnect, run "My secrets", "My setup" and "My
   data" again, then "My training runs" again. A finished run is skipped. A
   run that was cut off carries on from its last checkpoint and loses at
   most about 25 minutes.
7. Run the cell under "My selection". It prints a table of dev scores: each
   base unchanged, then the best checkpoint of every run, and names the
   winner by the rule in `ml/train/SELECTION.md`. Copy the table into the
   fine-tuning thread. It holds dev numbers only.

To try another setting, add a line to `RUNS` in the cell under "My training
runs" (the cell shows two examples: Casablanca switched off, and festival
noise switched on) and run that cell and "My selection" again. Runs that are
finished are not repeated.

### Push the winner

Do this once, when the runs are finished and the winner should be frozen.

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

- Colab disconnected: choose Runtime, then Run all again. Clips that are
  already saved are not run again, and models that are finished are skipped.
- A model is reported as "skipped, key missing": add its secret and run all
  again.
- A model is reported as "failed": the other models still finish, and the
  line shows the error. A model that fails 8 clips in a row is stopped at
  once, so a wrong key costs seconds, not hours. Fix the cause, then run all
  again to retry only what failed.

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
   are dev clips and how many were left out.
5. Run the cell under "My training runs". It trains the two base models one
   after the other, 4 epochs each. Expect about 1 to 2 hours per model. This
   is an estimate: the early check report gives the measured time per step
   and per checkpoint, and the estimate here is corrected from it.
   Leave the browser tab open. Lines that start with `dev at step` show the
   dev WER and CER as the run goes.
6. If Colab disconnects, reconnect, run "My secrets", "My setup" and "My
   data" again, then "My training runs" again. A finished run is skipped. A
   run that was cut off carries on from its last checkpoint and loses at
   most about 25 minutes.
7. Run the cell under "My selection". It prints a table of dev scores: each
   base unchanged, then the best checkpoint of every run, and names the
   winner by the rule in `ml/train/SELECTION.md`. Copy the table into the
   fine-tuning thread. It holds dev numbers only.

To try another setting, add a line to `RUNS` in the cell under "My training
runs" (the cell shows two examples: Casablanca switched off, and festival
noise switched on) and run that cell and "My selection" again. Runs that are
finished are not repeated.

### Push the winner

Do this once, when the runs are finished and the winner should be frozen.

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
  One full run writes roughly 150 GB of checkpoints, so more than four runs
  in one day can reach it. Wait a day, then run the cell again. The run
  resumes.
- To run from a branch that is not merged yet: in step 2 of the setup pick
  that branch in Colab, and in the cell under "My setup" change
  `REPO_REF = "main"` to the branch name before running it.
