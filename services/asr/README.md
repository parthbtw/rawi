# services/asr

The Rawi speech service: a FastAPI app deployed on Modal. It implements the
speech service half of [docs/contract.md](../../docs/contract.md):
`GET /health`, `POST /transcribe` and WebSocket `/stream`.

It runs one of two kinds of model, chosen by `RAWI_MODEL_ID`:

- `stub`, the default: fixed fake Arabic captions with realistic timing, so
  the web app can be built and tested without a GPU. The captions are
  placeholder sentences. They are not a transcript of the audio.
- A real speech model from Hugging Face, loaded on a Modal GPU at one exact
  commit. Version 0 of Rawi is `CohereLabs/cohere-transcribe-2.0`, the
  unchanged winner of the bake-off in `docs/benchmark.md`. Since
  13 December 2026 the live service runs the fine-tuned model
  `parthbtw/rawi-emirati-asr`, a private fine-tune of version 0 chosen by
  the rule in `ml/train/SELECTION.md`.

## Settings

The service reads these environment variables when it starts.

| Variable | Meaning | When it is not set |
| --- | --- | --- |
| `RAWI_MODEL_ID` | Which model answers. `stub`, or a Hugging Face repo id such as `CohereLabs/cohere-transcribe-2.0`. | `stub` |
| `RAWI_MODEL_REVISION` | The full 40 character commit id of the model repo to load. Required for a real model. A branch or tag name is refused, because it can move. | The stub needs none. A real model answers `model_unavailable`. |
| `RAWI_MODEL_FOLDER` | A folder inside the model repo that holds the model, such as `runs/my-run`. For trying a training checkpoint that sits in a folder of a shared repo. Only that folder is downloaded. | The model is read from the top level of the repo. |
| `RAWI_ALLOWED_ORIGINS` | Comma separated list of web origins whose pages may call the service from a browser, for example `http://localhost:3000,https://rawi.example`. | No browser origin is allowed. Tools such as curl still work. |
| `RAWI_LINE_TIMING` | Where caption line times come from: `words` or `vad`. See "Caption lines" below. | `words` |
| `RAWI_ASR_GPU` | The GPU type the deploy asked for, set by `modal_app.py`. When it is set, a real model refuses to load without a usable GPU, so it can never run slowly on the CPU unnoticed. | A real model may run on the CPU, as on a laptop. |

A browser page from an origin that is not in the list cannot read HTTP
answers (CORS), and its WebSocket handshake to `/stream` is refused with
HTTP 403.

## What a real model does

- `POST /transcribe` checks the upload as the contract says (field name,
  25 MB, accepted types, 300 seconds), decodes it to 16 kHz mono samples and
  gives those samples to the model.
- The answer is a list of caption lines, each a few seconds long and timed
  to when it was spoken. Speech on both sides of a silence is never joined
  into one line.
- A clip with no speech (silence, or only the steady hiss of a room) comes
  back with an empty `segments` list. The model is not even asked.
- A long stretch without speech inside a clip, five seconds or more of
  steady background, is not given to the model either. It hears a short
  pause in its place, and the caption times still count from the start of
  the clip. See "Long stretches without speech" below.
- `GET /health` reports `model_id`, `model_revision` (the commit that was
  really loaded) and `"streaming": false`.
- `/stream` has no live captions with a real model yet. It answers the
  `start` message with the error `streaming_unavailable` and closes with
  code 1008. It never sends stub captions under a real model's name.
- If the model cannot be loaded, `/health` and `/transcribe` answer 503 with
  `model_unavailable` and a message that says why.

### Model families

Two families load, told apart by `model_type` in the repo's `config.json`:

| `model_type` | Models | Word timestamps from |
| --- | --- | --- |
| `cohere_asr_v2` | Cohere Transcribe 2.0, 2.0 Nano, and models fine-tuned from them | The model's own alignment (`align_word_timestamps`) |
| `whisper` | Whisper, and models fine-tuned from it | The `transformers` pipeline with `return_timestamps="word"` |

A fine-tuned model keeps the family of its base, so swapping to it is a
change of `RAWI_MODEL_ID` and `RAWI_MODEL_REVISION` and nothing else. The
model and its processor are read from the same snapshot folder, so they
cannot come from different revisions.

### Caption lines

`rawi_asr/lines.py` turns timed words into lines:

1. A silence of 0.8 seconds or more between two words starts a new line. So
   does the end of a sentence (`.`, `?`, `!` and the Arabic marks).
2. A line of one or two words is joined to the line next to it when less
   than 1.5 seconds separates them, so a hesitation does not leave a
   fragment.
3. A line longer than 12 words or 7 seconds is cut at its longest pause,
   with a preference for a comma.

Lines are in time order, never overlap, always have an end after the start
and never have empty text, as the contract requires.

`RAWI_LINE_TIMING` picks where the times come from:

- `words` (default): the model's word timestamps. If the model gives text
  but no usable timestamps for a clip, that clip falls back to `vad`.
- `vad`: the audio itself. `rawi_asr/vad.py` finds the stretches loud enough
  to be speech, cuts them at pauses of 0.45 seconds, and the model
  transcribes each stretch on its own. Use it for a model whose word
  timestamps drift. Fine-tuning Cohere Transcribe does not train its
  timestamp heads, so check this before swapping to a fine-tuned model.

To check a model's word timestamps, look at the service log (on Modal:
https://modal.com/apps, open the app, then **Logs**). The service writes
one line when the model loads and one line for every clip, for example:

```
INFO rawi_asr.hf_engine: Loaded CohereLabs/cohere-transcribe-2.0 (cohere_asr_v2) at revision e317dfd3fbb332e2478a9d8f6672a5a73731ce6b on the GPU
INFO rawi_asr.hf_engine: Transcribed 36.7 s of audio in 1.9 s: 8 lines, timing from words, share of words inside speech regions 1.00
INFO rawi_asr.hf_engine: No speech found in 5.0 s of audio. The model was not asked.
```

The log never holds transcript text.

The share is how many words sit where the clip is loud. It is near 1.00
when timestamps are sound. Below 0.80 the service logs a warning that the
timestamps may be drifting, and `vad` is the safer setting. On quiet speech
over room noise the share reads low even when the times are right, because
the loudness check then finds only the loudest syllables. Judge a model's
timestamps on clear recordings.

Cohere Transcribe 2.0 sometimes times the first words of a clip inside a
long quiet lead, well before the speech starts. In 80 test clips with leads
of 2 to 60 seconds it did so twice, both times with a lead of 10 seconds or
more. The service therefore moves words that the model times more than one
second before the first speech in the clip, and spreads them between the
start of the speech and the first word it left alone. It does so only when
two things hold, because the loudness check does not hear faint speech
that the model can still transcribe and time correctly:

- the lead holds nothing but steady background (its loud and quiet frames
  are less than 4 dB apart), and
- the words in the lead are scattered, fewer than one word per second.
  Words that follow each other at the pace of speech stay where the model
  put them.

It logs a line when it moves words:

```
INFO rawi_asr.hf_engine: Moved 4 words that the model timed before the speech starts at 200.6 s.
```

Only the lead of a clip is guarded. A single short word timed early is not
moved, because it may be a real faint word. A steady lead of five seconds
or more is cut down to one second before the model hears the clip (next
section), so this guard is left with the leads shorter than that.

### Long stretches without speech

A model does not hear the long quiet parts of a clip. `rawi_asr/vad.py`
finds every stretch of steady background that lasts five seconds or more:
before the first speech, between two stretches of speech and after the
last. `rawi_asr/quiet.py` shortens each one before the model is asked. One
second of the background is kept next to whatever the stretch borders on,
the rest is cut out, and the two sides are blended over 10 milliseconds.
The times of the words that come back are then moved to where they belong
in the clip. A word that the model timed across a cut stays on the side of
its middle.

A stretch is steady background while no frame in it stands more than 4 dB
above the quiet level around it. Faint speech that the loudness check did
not count, a cough or a door stands out by more. It ends the stretch and
reaches the model with a second of background on each side. Nothing inside
a stretch of speech is ever cut, and a pause shorter than five seconds is
left alone. With `vad` line timing the model only ever gets the speech, so
nothing is cut there.

It logs a line when it cuts:

```
INFO rawi_asr.hf_engine: Cut 59.3 s without speech out of 71.0 s of audio before asking the model.
```

Why it exists: models answer worse for a long stretch of nothing than for
a short one. A checkpoint fine-tuned only on clips that contain speech has
never learned to write nothing. Given half a minute of room noise it kept
writing until it reached its length limit, which took about 10 seconds, it
sometimes invented a short phrase, and it lost a quiet sentence that
followed. Version 0 has a milder form: first words timed inside a long
lead, and words dropped or stretched next to a long silence in the middle
of a clip.

Measured on the test copy on 12 December 2026, with the same generated
clips for both models: read sentences of standard Arabic over generated
noise. "Right" means a text match of at least 0.85 with the sentence that
was read. The checkpoint is step 800 of the first fine-tuning run of Cohere
Transcribe 2.0, a trial and not the final model.

| Check | Version 0 before | Version 0 with the cut | Checkpoint before | Checkpoint with the cut |
| --- | --- | --- | --- | --- |
| Lines outside their sentence, 101 clips (95 for version 0 before) | 2 | 0 | 1 | 0 |
| Quiet sentence after a wait of 30 or 60 seconds, 8 clips right | 6 | 8 | 0 | 7 |
| Sentence in strong noise after such a wait, 8 clips right | 8 | 8 | 4 | 8 |
| The same sentences after a wait of 2 to 10 seconds, 24 clips right | 24 | 24 | 23 | 23 |
| One sentence followed by 60 seconds of silence | 2.0 s | 1.9 s | 11.5 s | 2.0 s |
| Eight 300 second clips at once, each ending in 19 seconds of silence | all in 51 s | all in 48 to 64 s | the eighth cut off at 150 s | all in 51 s |

"Version 0 before" is the live service, which did not have the early word
guard yet, except for the eight clips at once, which were timed on the test
copy on 11 December. Six clips of the set (two sentences in a row, five seconds of
silence and four recordings that hold one sentence) were not sent to the
live service that day, so its first row counts 95 clips. The sentence placed at 200 seconds of a 295 second clip, which
version 0 used to time 11 seconds early, comes back at 200.5 seconds from
both models with the cut. The clip with a faint phrase at 5 seconds, 52
seconds of room noise and a sentence at 60 seconds, which version 0
returned without its first three words once in three noise draws and with
its first word stretched back over 16 seconds once, comes back whole and on
time in all three, faint phrase included.

What the cut does not do:

- A long stretch that is not steady, such as traffic, music or people
  talking far away, is left in, and the limits above still hold there.
- Speech that is not louder than the background is cut out with it when
  it lasts five seconds or more. The cut keeps what rises more than 4 dB
  over the background, and a voice at the level of the room noise or under
  it does not. Version 0 can write such speech after a long wait, so
  something is lost there. Tried with real voices against version 0: a
  Mixat clip, 20 seconds of generated noise, then a second Mixat clip with
  its speech set to a chosen level against the noise, sent whole and with
  the cut already made. With the speech 3 dB over the noise or louder (4
  clips) the second sentence came back the same. At the level of the noise
  one of two clips lost the last words of its sentence. At 3 dB under the
  noise one clip lost its last words and the other lost the whole sentence
  in 2 of 3 tries, and at 6 dB under it lost the whole sentence.
  Without the cut version 0 wrote every one of these sentences, with some
  wrong words at the two lowest levels. The checkpoint was not tried on
  these clips. They are Mixat test clips used for playback, so the 4 dB
  limit was not adjusted to them.
- It does not make a model hear better. A faint sentence shortly before a
  loud one was written correctly by version 0 and wrongly or not at all by
  the checkpoint, with and without the cut.

### The fine-tuned model in the service

The frozen fine-tuned model (`parthbtw/rawi-emirati-asr` at revision
`13b28de7bbe81c08aad6e7defa603227b963b16f`) was sent the same generated
clips on the test copy on 13 December 2026, before it went live, and again
on the live service after the switch. It was trained with pauses, which
the trial checkpoint above was not.

| Check | Version 0 with the cut | Fine-tuned model, test copy | Fine-tuned model, live |
| --- | --- | --- | --- |
| Lines outside their sentence, 101 clips | 0 | 0 | 0 |
| Quiet sentence after a wait of 30 or 60 seconds, 8 clips right | 8 | 8 | 8 |
| Sentence in strong noise after such a wait, 8 clips right | 8 | 8 | 8 |
| The same sentences after a wait of 2 to 10 seconds, 24 clips right | 24 | 24 | 24 |
| One sentence followed by 60 seconds of silence | 1.9 s | 1.9 s | not sent |
| Eight 300 second clips at once, each ending in 19 seconds of silence | all in 48 to 64 s | all in 50 s | not sent |
| Ten clips with sounds but no speech (noise bursts, tones, claps, rumble), words written | 0 | 0 | not sent |

The line timing stays `words`: fine-tuning did not disturb the word times.
The fine-tuned model wrote the faint sentences that the trial checkpoint
garbled. These clips are read sentences of standard Arabic over generated
noise, so the table shows that the model is safe to run in the service. It
does not show how well it hears Emirati speech; `docs/benchmark.md` does.

The voice detection is a plain loudness check, not a trained detector. It
works when speech is clearly louder than the room. Whisper models can
invent words for noise between utterances. The Cohere Transcribe 2.0 Nano
model returned nothing for silence and for noise when tried.

## What the stub does

- `POST /transcribe` checks and decodes the upload like a real model, then
  returns the fake sentences that fit into the clip's length.
- `/stream` counts the audio it receives. Captions appear as the audio clock
  moves forward: a `partial` for each new word, then a `final` for the whole
  sentence.
- Speech starts 0.3 seconds in, runs at 0.4 seconds per word, and pauses 0.35
  seconds between sentences. The 12 sentences repeat for as long as audio
  keeps arriving.
- A clip shorter than 0.7 seconds returns an empty `segments` list.

## Run it on your own computer

The stub:

```bash
cd services/asr
uv sync
RAWI_ALLOWED_ORIGINS=http://localhost:3000 uv run uvicorn --factory rawi_asr.app:create_app --port 8000
```

Then, in a second terminal:

```bash
cd services/asr
uv run python smoke_check.py http://127.0.0.1:8000
```

The page http://127.0.0.1:8000/docs lists the HTTP endpoints and lets you
try them in the browser.

A real model needs the `model` dependency group (PyTorch and friends,
several gigabytes) and downloads the weights on first use. The small Nano
model runs on a laptop CPU:

```bash
cd services/asr
uv sync --group model
RAWI_MODEL_ID=CohereLabs/cohere-transcribe-2.0-nano \
RAWI_MODEL_REVISION=bb5db01cc62986c11ea68c7e141ca95a262cc35b \
uv run --group model uvicorn --factory rawi_asr.app:create_app --port 8000
```

## Run the tests

```bash
cd services/asr
uv sync
uv run pytest
```

The tests build their audio in memory and use a pretend model
(`tests/fakes.py`), so they need no audio files, no GPU, no model packages
and no network. `tests/test_contract_values.py` reads `docs/contract.md`
and fails if the limits, accepted types, error codes or the health example
stop matching it.

One file runs real models on real Arabic speech and is skipped unless asked
for. It loads the smallest public model of each family on the CPU and takes
a few minutes:

```bash
RAWI_REAL_MODEL_TESTS=1 uv run --group model pytest tests/test_real_models.py
```

## Deploy

The workflow `.github/workflows/deploy-asr.yml` deploys to Modal. There are
two copies of the service:

| Copy | Modal app | Deployed | From |
| --- | --- | --- | --- |
| live | `rawi-asr` | On every push to `main` that touches `services/asr`, or by hand | `main` only |
| dev | `rawi-asr-dev` | By hand only | Any branch |

The dev copy is for trying a change or a model without touching live.

Every run tests the code, confirms the Modal token works, deploys, and then
runs `smoke_check.py` against the running service. The check fails the run
if the service reports another model id or another revision than the one
that was meant to be deployed. With a real model the check also sends real
Arabic speech, two sentences with two seconds of silence between them, and
fails unless the lines come back on the right side of the silence, at the
right times, with text close to what was said, and unless a silent clip
comes back with no lines. The run summary on GitHub shows the URL, the
lines and the timings.

The check must run against the new copy, not the one that ran before. Two
things make sure of that. The workflow deploys with Modal's `recreate`
strategy, which stops the old containers as soon as the new version is
active and holds requests until a new container has started; callers see
a wait of one cold start, not an error. Modal recommends its default
strategy for production apps because it has no such wait; this service
accepts the wait on purpose, so that a deploy is never judged on old code.
And the check first asks
`GET /health` again, every 5 seconds for at most 10 minutes, until the
service answers in the current shape and reports the model and revision
that were meant. Only then does it run the other checks. A service that
says its model could not be loaded fails the check at once.

The URL has this form, where `<workspace>` is the Modal workspace name and
`<region>` is chosen by Modal:

```
https://<workspace>--rawi-asr.<region>.modal.run
```

The run summary of every deploy shows the real URL. The examples below
write it as `https://<workspace>--rawi-asr.<region>.modal.run`.

### What decides the live model

The live copy takes its model only from repository variables, set at
https://github.com/parthbtw/rawi/settings/variables/actions. They are plain
settings, not secrets.

| Variable | Used for | When it is not set |
| --- | --- | --- |
| `RAWI_MODEL_ID` | The model the live service runs. | `stub` |
| `RAWI_MODEL_REVISION` | The full commit id of that model. | A real model is refused before anything is deployed. |
| `RAWI_ALLOWED_ORIGINS` | The origins of the web app, comma separated. | `http://localhost:3000` |
| `RAWI_LINE_TIMING` | `words` or `vad`. | `words` |
| `RAWI_ASR_FREEZE` | Set to `true` to stop pushes to `main` from deploying live. A run started by hand still deploys. | Pushes deploy. |

### One time setup

Never paste a token into a chat, an issue or a file in this repo.

**1. The Modal token (two GitHub secrets)**

1. Open https://modal.com/settings/tokens and sign in.
2. Create a new token. Modal shows a token id that starts with `ak-` and a
   token secret that starts with `as-`. Keep that page open, because the
   secret is shown only once.
3. In a second tab open
   https://github.com/parthbtw/rawi/settings/secrets/actions
4. Click **New repository secret** (or the pencil icon if the name already
   exists). In **Name** type `MODAL_TOKEN_ID`. In **Secret** paste the token
   id. Save.
5. Do the same for `MODAL_TOKEN_SECRET` with the token secret.

To replace a token, create the new one, save both secrets again, run a
deploy, and only then delete the old token on the Modal page. The deploy
step "Check that the Modal token works" confirms the new one is accepted.

**2. A payment method on Modal (real model only)**

Modal does not give GPUs to a workspace without a payment method.

1. Open https://modal.com/settings/usage (Settings, then Usage and billing).
2. Add a card.
3. Set a usage limit on the same page (Modal also calls it a workspace
   budget). See "Cost" below for what to expect.

**3. The Hugging Face token (a Modal secret, real model only)**

The weights are downloaded while the Modal image is built, with a read
token. A private model repo cannot be read without it. Modal builds that
part of the image again when the model id, the revision or the folder
changes, because they are arguments of the build step
(`DOWNLOAD_ARGUMENTS` in `modal_app.py`). Modal does not look at the
environment variables of a build step for this, so a model named only
there would be deployed onto the weights of the model before it.

1. Open https://huggingface.co/settings/tokens and create a token of type
   **Read**. Copy it.
2. Open https://modal.com/secrets and click **Create new secret**.
3. Choose **Hugging Face** (or **Custom**). The key must be `HF_TOKEN` and
   the value is the token you copied.
4. Name the secret `rawi-hf` and save.

The running service never sees this token. It is used only during the
image build.

### Switch the live service to a real model

This is a deliberate step. Nothing switches the model on its own.

1. Open https://github.com/parthbtw/rawi/settings/variables/actions
2. Set these repository variables (click **New repository variable**, or
   the pencil icon to change one):

   | Name | Value for the fine-tuned model (live since 13 December 2026) | Value for version 0 |
   | --- | --- | --- |
   | `RAWI_MODEL_ID` | `parthbtw/rawi-emirati-asr` | `CohereLabs/cohere-transcribe-2.0` |
   | `RAWI_MODEL_REVISION` | `13b28de7bbe81c08aad6e7defa603227b963b16f` | `e317dfd3fbb332e2478a9d8f6672a5a73731ce6b` |
   | `RAWI_ALLOWED_ORIGINS` | the web app's addresses, comma separated | the same |

3. Open https://github.com/parthbtw/rawi/actions/workflows/deploy-asr.yml
4. Click **Run workflow**. Leave the branch on `main` and the target on
   `live`. Leave the other four boxes empty. Click the green **Run
   workflow** button.
5. Wait for the green tick. The first deploy of a model takes about 3 to
   5 minutes, because Modal builds an image with the weights in it. Open
   the run and read the summary: it shows the model id and revision the
   live service reports, and the lines it returned for the real speech.
6. To keep that version in place, set the repository variable
   `RAWI_ASR_FREEZE` to `true`. Later merges then leave the live service
   alone until you run the workflow by hand.

To swap to another model later, change `RAWI_MODEL_ID` and
`RAWI_MODEL_REVISION` and run the workflow again. To go back to the stub,
delete `RAWI_MODEL_ID` (or set it to `stub`) and run the workflow.

To go back from the fine-tuned model to version 0, set the two variables to
the values in the last column and run the workflow again. Modal keeps the
image of a model it has built, so going back does not download the weights
again. Both directions were tried on the test copy on 13 December 2026
before the live switch: each model loaded its own weights, and no image was
built a second time.

The fine-tuned model sits in a private repo. The token in the Modal secret
`rawi-hf` is of type **Read**, which reads every private repo of the
account that made it. A **Fine-grained** token would have to list the repo.

To find a model's commit id: open its page on Hugging Face, click **Files
and versions**, then **History**, and copy the full id of the newest commit.

### Try a branch or a model on the dev copy

1. Open https://github.com/parthbtw/rawi/actions/workflows/deploy-asr.yml
2. Click **Run workflow**. Pick the branch, set the target to `dev`, and
   type the model id and its commit id into the first two boxes (or leave
   them empty to use the repository variables).
3. Two more boxes are for the dev copy only, and both may stay empty:
   - **model_folder**: a folder inside the model repo, when the model is
     not at the top level of the repo. A training run in the scratch repo
     sits in a folder such as `runs/<name of the run>`.
   - **line_timing**: `words` or `vad`, to try a line timing without
     changing the repository variable that the live copy reads.
4. The run summary shows the dev URL.

The live copy has no folder setting: it always reads the model from the top
level of its repo, and a run for live with any of the four boxes filled in
is refused before anything is deployed.

Stop the dev copy when it is no longer needed: on https://modal.com/apps
open `rawi-asr-dev` and click **Stop app**. It costs nothing while idle, so
this is only for tidiness.

### Check the live service

Put the real URL in place of the one below. The angle brackets are not
part of it.

```bash
curl "https://<workspace>--rawi-asr.<region>.modal.run/health"
```

The answer names the model, for example:

```json
{"status":"ok","model_id":"CohereLabs/cohere-transcribe-2.0","model_revision":"e317dfd3fbb332e2478a9d8f6672a5a73731ce6b","streaming":false}
```

To send real speech, first build the two test clips. This downloads two
sentences of public read speech and writes `two_utterances.wav` (two
sentences with two seconds of silence between them) and `silence.wav`:

```bash
cd services/asr
python3 check_clips.py
```

Then send them. curl needs the file type, because it does not know that a
`.wav` file is audio:

```bash
curl -F "audio=@two_utterances.wav;type=audio/wav" "https://<workspace>--rawi-asr.<region>.modal.run/transcribe"
curl -F "audio=@silence.wav;type=audio/wav" "https://<workspace>--rawi-asr.<region>.modal.run/transcribe"
```

The first answer has lines up to about 10 seconds, nothing between 10 and
12, and lines again from about 12 seconds. The second has `"segments":[]`.

The first call after a quiet spell waits for a new container. See "Speed".

## Speed

`measure_speed.py` times a running service on real speech:

```bash
cd services/asr
uv run python measure_speed.py "https://<workspace>--rawi-asr.<region>.modal.run" 30 300
```

The deploy workflow runs it after every deploy of a real model and puts the
numbers in the run summary.

Measured on 11 December 2026 on the test copy (`rawi-asr-dev`), running
`CohereLabs/cohere-transcribe-2.0` on one L4 GPU. Times are whole requests
as a caller sees them, upload included.

| What | Time |
| --- | --- |
| Cold start: `GET /health` when no container is running | Usually 19 to 31 seconds (five runs). About 2 minutes once and over 4 minutes once, see below |
| 30 second clip sent to a sleeping service (cold start included) | 22 seconds |
| 30 second clip, first one after a cold start | 4 seconds |
| 30 second clip, warm | 1.7 seconds |
| 300 second clip, warm | 5.6 seconds |
| 8 clips of 300 seconds sent at the same moment, warm | The last answer came after 51 seconds |

The fine-tuned model is as fast. Measured on 13 December 2026, on the
test copy and on the live service: a 30 second clip took 1.8 to 2.0
seconds warm, the 300 second clip 5.7 to 8.3 seconds, eight 300 second
clips sent at the same moment were all answered within 50 seconds, the
first answer after a deploy came after about 30 seconds, and one wake from
sleep took 17 seconds.

Three things to know:

- **Cold start.** The service sleeps when nobody has used it for 5 minutes.
  The next request then waits while Modal starts a container and the model
  loads into the GPU. That usually takes 20 to 30 seconds, but not always:
  in one night of testing, one start took about 2 minutes and one took over
  4 minutes, with nothing deployed in between and no incident on
  Modal's status page. The first start after a deploy took about 3 minutes.
  The cause is on Modal's side and was not found. On a test day, keep a
  container warm (below). Do not count on a fast wake.
- **Modal's 150 second limit.** An HTTP request must answer within 150
  seconds. After that Modal answers with a redirect, which does not work
  for browser calls that need CORS. The longest clip the contract allows
  (300 seconds) takes under 6 seconds warm, so a warm service never
  reaches the limit and the contract's clip limit stays as it is. A clip
  sent to a sleeping service waits for the cold start as well. On a usual
  start that is about 30 seconds in all. On a slow start it passes 150
  seconds, and the clip then fails in the browser instead of arriving late.
- **Many clips at once.** One container transcribes one clip at a time and
  takes up to 16 requests (`MAX_CONCURRENT_INPUTS` in `modal_app.py`); the
  others wait their turn. A 300 second clip holds the GPU for about 5
  seconds, so 16 of them arriving together are all answered in about 80
  seconds, inside the limit. More than 16 at once start the second
  container.

## Cost

Prices from modal.com/pricing on 11 December 2026. Modal bills by the
second for containers that are running.

| State | What runs | Cost |
| --- | --- | --- |
| Idle (asleep) | Nothing | $0 per hour |
| Warm, real model | One container: an L4 GPU ($0.000206 per second), 2 CPU cores and 8 GiB of memory | About $0.90 per hour |
| Warm, stub | One small CPU container | Under $0.01 per hour |

A container stays up for 5 minutes after its last request, so one clip
after a quiet spell costs about 8 cents in all. The service never runs more
than 2 containers at once (`MAX_CONTAINERS` in `modal_app.py`), so the most
it can cost is about $1.80 per hour, however much traffic arrives. The
Starter plan includes $30 of credits a month.

### Keep one container warm on test days

1. Open https://github.com/parthbtw/rawi/actions/workflows/asr-warm.yml
2. Click **Run workflow**, leave **warm** on `on` and **target** on `live`,
   and click the green button.
3. Do this about 10 minutes before the first person speaks, then send one
   clip and check that captions come back.
4. When the testing is over, run it again with **warm** set to `off`.

While it is on, one container runs all the time: about $0.90 per hour, or
about $22 per day if left on. This changes nothing else about the service
and does not redeploy it. A later deploy turns it off again.

## Limits that come from Modal

Checked against the Modal docs on 10 and 11 December 2026.

- An HTTP request must answer within 150 seconds (see "Speed").
- One WebSocket message can be at most 2 MiB. The recommended 250
  millisecond audio frame is 8000 bytes.
- Modal keeps one function call open per WebSocket connection, so the
  function timeout in `modal_app.py` is 35 minutes, longer than the 30
  minutes of audio one connection may carry.
- A workspace needs a payment method before it can use a GPU.

## Layout

| File | What it holds |
| --- | --- |
| `rawi_asr/app.py` | The FastAPI app, upload checks and error shapes. |
| `rawi_asr/audio.py` | Decodes an upload to 16 kHz mono samples and measures it. |
| `rawi_asr/engines.py` | What an engine is, and which one a model id gets. |
| `rawi_asr/hf_engine.py` | The real engine: loads a pinned Hugging Face model of either family. |
| `rawi_asr/lines.py` | Groups timed words into caption lines. |
| `rawi_asr/vad.py` | Finds the stretches of a clip loud enough to be speech, and the long stretches of steady background. |
| `rawi_asr/quiet.py` | Cuts those long stretches out before the model hears the clip and puts the word times back. |
| `rawi_asr/stub.py` | The fake captions and their timing. |
| `rawi_asr/streaming.py` | The `/stream` conversation. |
| `rawi_asr/config.py` | Environment variables and the limits from the contract. |
| `rawi_asr/errors.py` | Error codes, HTTP statuses and WebSocket close codes. |
| `modal_app.py` | The Modal app: image, GPU, limits and the web function. |
| `deploy_plan.py` | Decides what the deploy workflow deploys, and refuses unsafe plans. |
| `smoke_check.py` | Checks a running service, including the model, revision and real speech. |
| `check_clips.py` | Fetches the real speech for the checks and builds test clips. |
| `measure_speed.py` | Times a running service on 30 and 300 second clips. |
