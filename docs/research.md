# Research log

Facts checked against current sources, with the date and where they were
checked. Add a row when you verify something. Do not build on a fact that is
not in this file or in the linked source.

## Verified on 10 December 2026

### Web stack

| Fact | Source |
| --- | --- |
| Next.js latest stable is 16.5.1. It needs Node.js 20.9 or newer. | npm registry, `next` |
| The official template enables `cacheComponents` and `partialPrefetching`, and loads Tailwind 4 through `@tailwindcss/turbopack`. | `create-next-app@16.5.1` output |
| React 19.3.1, Tailwind CSS 4.3.3 (template pin), ESLint 10, Vitest 5.1.2. | npm registry |
| TypeScript 7.0.2 is the latest release, but `eslint-config-next@16.5.1` supports TypeScript below 6.1 only. The app stays on TypeScript 5.9. | npm registry, peer dependencies of `eslint-config-next` |
| `next dev` writes an `AGENTS.md` file by default. The text contains em dashes, so it is turned off with `agentRules: false` and `experimental.agentUpgrade: false`. | Bundled docs, `agentRules` page |
| A PWA needs a web app manifest and HTTPS to be installable. A service worker is optional for installing. Next.js builds the manifest from `app/manifest.ts`. | Bundled docs, PWA guide |
| For full offline caching the Next.js docs point to Serwist (`@serwist/turbopack` 9.6.0). Rawi does not use it yet, because captions need a connection anyway. The app ships a small hand written service worker with an offline page instead. | Bundled docs, PWA guide; npm registry |

### Python stack

| Fact | Source |
| --- | --- |
| FastAPI 0.166.0, needs Python 3.11 or newer. | PyPI |
| Modal 1.7.0, supports Python 3.11 to 3.15. | PyPI |
| Ruff 0.17.6, pytest 9.2.0, jiwer 4.0.0, jsonschema 4.26.0. | PyPI |
| FastAPI 0.166.0 and Modal 1.7.0 install together (with Starlette 1.10.0 and Pydantic 2.14.4). | `uv sync` in `services/asr` |
| CI and Colab target Python 3.12. | Project choice |

### Speech service on Modal

| Fact | Source |
| --- | --- |
| A FastAPI app is served on Modal by a function with `@app.function`, `@modal.concurrent` and `@modal.asgi_app()` that returns the app. | Modal docs, guide "Web Functions" (`/docs/guide/webhooks`) |
| Functions with `@modal.asgi_app` support WebSockets. Modal keeps one function call per connection, and one WebSocket message can be at most 2 MiB. | Same page, section "WebSockets" |
| A function times out after 300 seconds unless `timeout` is set (up to 24 hours). The service sets 35 minutes so a 30 minute stream fits. | Modal docs, guide "Timeouts" |
| An HTTP request to a web function must answer within 150 seconds. After that Modal answers with a 303 redirect, which does not work for calls that need CORS. | Modal docs, guide "Request timeouts" (`/docs/guide/webhook-timeouts`) |
| A deployed web function is served at `https://<workspace>--<label>.modal.run`. The service uses the label `rawi-asr`. | Modal docs, guide "Web Function URLs" |
| GitHub Actions deploy with `modal deploy` and the environment variables `MODAL_TOKEN_ID` (starts with `ak-`) and `MODAL_TOKEN_SECRET` (starts with `as-`). Tokens are made at `modal.com/settings/tokens`. | Modal docs, guide "Continuous deployment" and reference "modal.config" |
| `modal.Image.uv_sync()` builds the image from `pyproject.toml` and `uv.lock`. It exists since Modal 1.1.0. | Docstring in `modal` 1.7.0 |
| PyAV 19.0.2 (`av`) needs Python 3.12 or newer, so `services/asr` now needs Python 3.12. Its wheel carries FFmpeg with decoders for every audio type in the contract (WAV, WebM and Ogg with Opus, MP3, MP4 with AAC, FLAC). | PyPI; decoding each type in the service tests |
| Starlette 1.10 runs its test client on `httpx2` (2.18.1) and warns that plain `httpx` is deprecated for it. The service tests use `httpx2`. | Warning text in Starlette 1.10.0; PyPI |
| uvicorn 0.56.0 and websockets 17.4 are the current releases. They are used for local runs and the smoke check. | PyPI |

### Models and datasets

| Fact | Source |
| --- | --- |
| `CohereLabs/cohere-transcribe-arabic-07-2026` exists on Hugging Face. It is gated, Apache 2.0, about 2.07 billion parameters, loads with `AutoModelForSpeechSeq2Seq`, last updated 7 December 2026. | Hugging Face model page |
| `openai/whisper-large-v3` (Apache 2.0) and `openai/whisper-large-v3-turbo` (MIT) exist and are not gated. | Hugging Face model pages |
| `UBC-NLP/Casablanca` has a `UAE` config with a `test` split (813 clips) and a `validation` split (813 clips). There is no train split. Columns: `audio`, `seg_id`, `transcription`, `gender`, `duration`. | Hugging Face dataset page |
| Casablanca is licensed CC BY-NC-ND 4.0: non-commercial use only and no derivative works. | Hugging Face dataset page |

### Supabase

| Fact | Source |
| --- | --- |
| Supabase has new API keys: a publishable key (`sb_publishable_...`) for browsers and a secret key (`sb_secret_...`) for servers. The legacy `anon` and `service_role` keys keep working only until the end of 2026. Rawi uses the new keys. | Supabase docs, "Migrating to publishable and secret API keys" |

### CI

| Fact | Source |
| --- | --- |
| Current action versions: `actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`, `astral-sh/setup-uv@v10.4.2` (no moving `v10` tag exists). | Tags on each action's repository |

## Not verified yet

| Question | Owner |
| --- | --- |
| How to get Mixat from MBZUAI, its splits, its licence and whether terms must be accepted. | Thread B |
| Whether Casablanca asks for terms to be accepted before download. The dataset page did not show it as gated when checked, but this was not tested with a download. | Thread B |
| The current best OpenAI transcription model and the current Gemini model for the API baselines. | Thread B |
| Whether Colab offers the RTX Pro 6000 (96 GB) runtime on Parth's plan. | Thread B |
| A real deploy of `services/asr` to Modal, and a WebSocket session through Modal. Both are checked by the deploy workflow the first time it runs with the Modal secrets in place. | Thread C |
