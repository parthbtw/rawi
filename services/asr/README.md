# services/asr

The Rawi speech service: a FastAPI app deployed on Modal. It implements the
speech service half of [docs/contract.md](../../docs/contract.md):
`GET /health`, `POST /transcribe` and WebSocket `/stream`.

Right now it only has the stub model. The stub returns fixed fake Arabic
captions with realistic timing, so the web app can be built before the real
model exists. The captions are placeholder sentences. They are not a
transcript of the audio that was sent.

## Settings

The service reads two environment variables when it starts.

| Variable | Meaning | When it is not set |
| --- | --- | --- |
| `RAWI_MODEL_ID` | Which model answers. `stub` selects the fake captions. Any other value is reported as `model_unavailable` until the real model is added. | `stub` |
| `RAWI_ALLOWED_ORIGINS` | Comma separated list of web origins whose pages may call the service from a browser, for example `http://localhost:3000,https://rawi.example`. | No browser origin is allowed. Tools such as curl still work. |

A browser page from an origin that is not in the list cannot read HTTP
answers (CORS), and its WebSocket handshake to `/stream` is refused with
HTTP 403.

## What the stub does

- `POST /transcribe` checks the upload exactly as the contract says (field
  name, 25 MB, accepted types, 300 seconds) and really decodes the audio to
  measure its length. Then it returns the fake sentences that fit into that
  length.
- `/stream` counts the audio it receives. Captions appear as the audio clock
  moves forward: a `partial` for each new word, then a `final` for the whole
  sentence. Sending audio at the speed it was recorded gives captions at a
  natural pace.
- Speech starts 0.3 seconds in, runs at 0.4 seconds per word, and pauses 0.35
  seconds between sentences. The 12 sentences repeat for as long as audio
  keeps arriving.
- A clip shorter than 0.7 seconds returns an empty `segments` list, which is
  handy for testing the "no speech found" case.

## Run it on your own computer

```bash
cd services/asr
uv sync
RAWI_ALLOWED_ORIGINS=http://localhost:3000 uv run uvicorn rawi_asr.app:app --port 8000
```

Then, in a second terminal:

```bash
cd services/asr
uv run python smoke_check.py http://127.0.0.1:8000
```

The page http://127.0.0.1:8000/docs lists the HTTP endpoints and lets you
try them in the browser.

## Run the tests

```bash
cd services/asr
uv sync
uv run pytest
```

The tests build their audio clips in memory, so no audio files are needed.
`tests/test_contract_values.py` reads `docs/contract.md` and fails if the
limits, accepted types or error codes in the code stop matching it.

## Deploy

The workflow `.github/workflows/deploy-asr.yml` deploys to Modal whenever a
change under `services/asr` lands on `main`. It runs the tests, deploys,
then runs `smoke_check.py` against the live URL. The run summary on GitHub
shows the URL and the check results.

The live URL has this form, where `<workspace>` is the Modal workspace name:

```
https://<workspace>--rawi-asr.modal.run
```

### One time setup: the two GitHub secrets

The workflow needs a Modal token. A token has two parts, an id and a secret.
Never paste either part into a chat, an issue or a file in this repo.

1. Open https://modal.com/settings/tokens and sign in.
2. Create a new token. Modal shows a token id that starts with `ak-` and a
   token secret that starts with `as-`. Keep that page open, because the
   secret is shown only once.
3. In a second tab open
   https://github.com/parthbtw/rawi/settings/secrets/actions
4. Click **New repository secret**. In **Name** type `MODAL_TOKEN_ID`. In
   **Secret** paste the token id. Click **Add secret**.
5. Click **New repository secret** again. In **Name** type
   `MODAL_TOKEN_SECRET`. In **Secret** paste the token secret. Click
   **Add secret**.

If a deploy fails with "Token ID is malformed" or a message about the Modal
secrets, one of the two values was saved wrongly. Create a new token and
save both secrets again with the pencil icon next to each name. Each secret
holds only its value: no spaces, no quotes and no other text.

### Optional: repository variables

These are plain settings, not secrets. Set them at
https://github.com/parthbtw/rawi/settings/variables/actions with
**New repository variable**. The next deploy picks them up.

| Variable | Used for | When it is not set |
| --- | --- | --- |
| `RAWI_ALLOWED_ORIGINS` | The origins of the web app, comma separated. Add the Vercel address of the web app here once it exists. | `http://localhost:3000` |
| `RAWI_MODEL_ID` | The model the deployed service uses. | `stub` |

### Start a deploy by hand

1. Open https://github.com/parthbtw/rawi/actions/workflows/deploy-asr.yml
2. Click **Run workflow**, leave the branch on `main`, and click the green
   **Run workflow** button.

### Check the live service

```bash
curl https://<workspace>--rawi-asr.modal.run/health
```

The answer is `{"status":"ok","model_id":"stub"}`. The first call after a
quiet spell can take a few seconds while Modal starts a container.

To send a clip, give curl the file type, because curl does not know that a
`.wav` file is audio:

```bash
curl -F "audio=@clip.wav;type=audio/wav" https://<workspace>--rawi-asr.modal.run/transcribe
```

## Limits that come from Modal

Checked against the Modal docs on 10 December 2026. They matter more once
the real model is in.

- An HTTP request must answer within 150 seconds. After that Modal answers
  with a redirect, which does not work for browser calls that need CORS. A
  300 second clip must therefore be transcribed in under 150 seconds.
- One WebSocket message can be at most 2 MiB. The recommended 250
  millisecond audio frame is 8000 bytes.
- Modal keeps one function call open per WebSocket connection, so the
  function timeout in `modal_app.py` is 35 minutes, longer than the 30
  minutes of audio one connection may carry.
- The service scales to zero when idle and runs at most 2 containers at
  once, as a ceiling on cost. The stub needs no GPU.

## Layout

| File | What it holds |
| --- | --- |
| `rawi_asr/app.py` | The FastAPI app, upload checks and error shapes. |
| `rawi_asr/streaming.py` | The `/stream` conversation. |
| `rawi_asr/stub.py` | The fake captions and their timing. |
| `rawi_asr/engines.py` | Picks the engine for a model id. The real model plugs in here. |
| `rawi_asr/audio.py` | Decodes an upload to measure its length. |
| `rawi_asr/config.py` | Environment variables and the limits from the contract. |
| `rawi_asr/errors.py` | Error codes, HTTP statuses and WebSocket close codes. |
| `modal_app.py` | The Modal app that serves the FastAPI app. |
| `smoke_check.py` | Checks a running service on all three endpoints. |
