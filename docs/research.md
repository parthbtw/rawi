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
| `UBC-NLP/Casablanca` is not gated. No terms have to be accepted and the first clips of `UAE` `test` download without a token. The audio is 44.1 kHz stereo WAV. | Hugging Face API (`gated: false`); streamed 3 clips from the sandbox |
| Access to `CohereLabs/cohere-transcribe-arabic-07-2026` is granted automatically once the terms on its page are accepted (`gated: auto`). Loading it needs `HF_TOKEN`. | Hugging Face API |
| The Cohere Arabic model card now points to two newer models that it says do better on Arabic: `CohereLabs/cohere-transcribe-2.0` (2.15 billion parameters) and `CohereLabs/cohere-transcribe-2.0-nano` (456 million). Both are Apache 2.0 and not gated. Both were added to the bake-off. | Model cards on Hugging Face |
| The Cohere Arabic model card warns of "inconsistent performance on code-switched audio". Mixat is code-switched, so expect this to show. | Model card |
| `transformers` 5.27.0 is the first release that ships both Cohere speech architectures (`cohere_asr` and `cohere_asr_v2`). `AutoModelForSpeechSeq2Seq` and `AutoProcessor` load both. The 2.0 model card still says to install from git, which is no longer needed. | Source at tag `v5.27.0`; ran the 2.0 Nano model on CPU |
| Mixat: `MBZUAI/MIXAT` on Hugging Face holds only the train split (3,727 clips). The test split (1,585 clips, one female speaker from a second podcast) is in `sqrk/mixat-tri`, the repo the authors' project page links to. Not gated. Licence CC BY-NC-SA 4.0. Columns: `audio`, `transcript`, `transliteration`, `translation`, `language`, `duration_ms`. The audio is 44.1 kHz stereo WAV. | https://h-aldarmaki.github.io/mixat; Hugging Face dataset pages and API; streamed 3 clips from the sandbox |
| Mixat `transcript` writes code-switched English in Latin letters inside square brackets. `transliteration` writes the same words in Arabic letters, also in brackets. The `sqrk/mixat-tri` transcripts are corrected versions of the original release. | Dataset card and preview; project page |
| The bake-off pins both test sets to a revision: `sqrk/mixat-tri` at `ea2f4bb` and `UBC-NLP/Casablanca` at `8951b1b`. | Hugging Face API, `sha` field |
| OpenAI's recommended transcription model is `gpt-transcribe`, at $0.0045 per minute. `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` and `gpt-4o-transcribe-diarize` are deprecated and shut down on 26 February 2027. `gpt-transcribe` takes `languages` (a list) in place of `language`. Files up to 25 MB. | https://developers.openai.com/api/docs/guides/speech-to-text and the `gpt-transcribe` model page |
| Gemini's speech to text model is `gemini-3.5-transcribe`, called with `client.interactions.create` on API version `v1beta` in the `google-genai` SDK. Its only Arabic language code is `ar-EG`, so the bake-off lets it detect the language. The SDK reads `GEMINI_API_KEY`. | https://ai.google.dev/gemini-api/docs/transcribe and the model page; `google-genai` 3.9.0 README |
| Library versions used on Colab: `transformers` 5.27.0, `datasets` 5.2.0, `torch` 2.15.0, `openai` 3.66.0, `google-genai` 3.9.0. `datasets` returns the original file bytes with `Audio(decode=False)`, so no audio decoding library is needed from it. | PyPI; installed and ran in the sandbox |

### Text to speech for the heritage set

Checked on 11 December 2026.

| Fact | Source |
| --- | --- |
| Azure Speech has two UAE Arabic voices, `ar-AE-FatimaNeural` and `ar-AE-HamdanNeural`. It also has two voices each for Bahrain, Kuwait, Oman, Qatar and Saudi Arabia (`ar-BH`, `ar-KW`, `ar-OM`, `ar-QA`, `ar-SA`). | https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts |
| Amazon Polly has two Gulf Arabic voices under `ar-AE`, Hala and Zayd. No mainstream provider checked offers more than two UAE voices, so a test set and a training set cannot both use UAE voices without sharing one. | https://docs.aws.amazon.com/polly/latest/dg/available-voices.html |
| The Azure text to speech REST call is a POST of SSML to `https://<region>.tts.speech.microsoft.com/cognitiveservices/v1` with the headers `Ocp-Apim-Subscription-Key`, `Content-Type: application/ssml+xml`, `X-Microsoft-OutputFormat` and `User-Agent`. `uaenorth` is one of the regions. `riff-24khz-16bit-mono-pcm` is one of the output formats. | https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech |
| The Azure free tier (F0) gives 0.5 million neural characters a month and allows 20 text to speech requests per 60 seconds. | https://azure.microsoft.com/en-us/pricing/details/cognitive-services/speech-services/ and https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits |

### Scoring fine-tuned checkpoints

Checked on 11 December 2026.

| Fact | Source |
| --- | --- |
| In `transformers` 5.27.0, `pipeline(...)` and `from_pretrained(...)` both take `revision`, which can be a branch name, a tag name or a commit ID. The bake-off passes the full commit ID of a fine-tuned checkpoint, so the weights that load cannot change under the run. | `src/transformers/pipelines/__init__.py` and `src/transformers/modeling_utils.py` at the tag `v5.27.0` on GitHub |
| `transformers` 5.27.0 no longer records the loaded commit on the model config (`_commit_hash` is dropped on load). The scripts therefore do not try to read back which commit was loaded. They rely on the commit ID being immutable. | The same files |

### Supabase

| Fact | Source |
| --- | --- |
| Supabase has new API keys: a publishable key (`sb_publishable_...`) for browsers and a secret key (`sb_secret_...`) for servers. The legacy `anon` and `service_role` keys keep working only until the end of 2026. Rawi uses the new keys. | Supabase docs, "Migrating to publishable and secret API keys" |

### Heritage glossary sources

| Fact | Source |
| --- | --- |
| UNESCO Intangible Cultural Heritage element pages on `ich.unesco.org` can be read by a script. The `/ar/` pages show the same English text, so they do not confirm Arabic spellings. | Fetched 20 UAE element pages |
| Abu Dhabi Media Office articles (`www.mediaoffice.abudhabi/en/...`) have an Arabic version at the same address with `/ar/` in place of `/en/`. This is the main source for Al Dhafra festival terms and their Arabic spellings. | Fetched 33 articles in both languages |
| `abudhabiculture.ae` has a `robots.txt` that disallows all automated access, so the glossary does not use it. A person can still read it in a browser. | Its `robots.txt` |
| `wam.ae` pages are built in the browser and return no article text to a script. | Fetched article pages |
| `aldhafrafestival.ae`, `liwadatefestival.ae`, `emiratesfalconersclub.com`, `torath.gov.ae` and `cultureall.ae` could not be reached from the cloud sandbox. `britannica.com` returned 403. | Connection attempts |
| The Wikipedia API returned 429 from the cloud sandbox. Article pages load when requests are spaced one second apart. | Fetched about 220 article pages |
| The glossary has 138 entries, 131 verified and 7 needing review. The method and limits are in `packages/glossary/VERIFICATION.md`. | `packages/glossary/evidence.json` |
| 93 of the 138 entries are marked `distinctive` and 45 are not. The flag is a judgement, not a fact from a source, and no native speaker has checked it. The rule and the closest calls are in `packages/glossary/VERIFICATION.md`. | `packages/glossary/glossary.json` |

### CI

| Fact | Source |
| --- | --- |
| Current action versions: `actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`, `astral-sh/setup-uv@v10.4.2` (no moving `v10` tag exists). | Tags on each action's repository |

## Verified on 11 December 2026

### Fine-tuning

| Fact | Source |
| --- | --- |
| `CohereLabs/cohere-transcribe-2.0` is open weights, Apache 2.0, not gated, 2.15 billion parameters stored in bf16, architecture `cohere_asr_v2`. The fine-tuning pipeline pins revision `e317dfd`. | Hugging Face model page and API |
| Cohere Transcribe 2.0 can be fully fine-tuned with the released `transformers` 5.27.0. With `processor_kwargs={"output_labels": True}` the processor returns `labels` and the model returns a loss. The loss covers the transcript only: training the word timestamp and word boundary heads is not supported. The processor refuses training audio that enters its chunking path, so training clips must be 30 seconds or shorter. | `transformers` docs, model page "Cohere ASR v2", section "Training"; source of 5.27.0; one real weight update on `CohereLabs/cohere-transcribe-2.0-nano` (same architecture) in the sandbox, loss 5.73 before and 1.26 after |
| `openai/whisper-large-v3` is open weights, Apache 2.0, not gated, 1.54 billion parameters stored in fp16. The pipeline pins revision `06f233f`. Full fine-tuning uses the standard `WhisperForConditionalGeneration` loss. | Hugging Face model page and API; three real weight updates on `openai/whisper-small` in the sandbox |
| A full fine-tune keeps 32 bit master weights, gradients and two Adam moments: 16 bytes per parameter, so about 35 GB for Cohere Transcribe 2.0 and 25 GB for Whisper large-v3 before activations. Both fit a 96 GB GPU one at a time. The early check measures the real peak. | Arithmetic from the parameter counts; not yet measured on a GPU |
| The Mixat train split in `sqrk/mixat-tri` (3,727 clips, revision `ea2f4bb`) has corrected transcripts and states CC BY-NC-SA 4.0. `MBZUAI/MIXAT` holds the same split and states no licence. Training reads `data/train-*.parquet` of `sqrk/mixat-tri` only, so no test file is listed or downloaded. | Dataset cards; Hugging Face API; streamed clips from the sandbox |
| Mixat train is about 8.8 hours. Clip lengths run from a few milliseconds to 31.0 seconds, so a few clips are over the 30 second limit and some are too short to hold a word. | Dataset viewer statistics for the train split |
| The Casablanca Emirati validation split is 813 clips, about 1.0 hour, the longest 24.9 seconds. | Dataset viewer statistics for `UAE` `validation` |
| Some Mixat train clips hold more speech than their transcript: the audio runs on after the transcript ends, or a second speaker is not written down. In the first 24 clips, 6 showed this when an unchanged model transcribed them. Training on such clips teaches a model to stop early. The same check on the first 560 Casablanca validation clips flagged 2. | `python -m rawi_train screen` with `CohereLabs/cohere-transcribe-2.0-nano`, unchanged, on training sources only |
| Reading a dataset with `streaming=True` and then exiting can crash Python during shutdown ("PyGILState_Release") with `datasets` 5.2.0 and `pyarrow` 26.0.1, after all work is done. The clip fetch therefore runs as its own process and ends it directly. | Reproduced in the sandbox |
| SADA (`sdaiancai/sada2022` on Kaggle) is about 667 hours of Saudi television speech (Najdi, Hijazi, Khaliji and other dialects), licensed CC BY-NC-SA 4.0. It is Saudi, not Emirati. | Kaggle dataset page (licence field); dataset card of a Hugging Face mirror |
| A Hugging Face fine-grained token can be limited to write access on one model repo, and a link can prefill the form: `https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=<name>&repos=model:<owner>/<repo>&repoPermissions=repo.write`. | Hugging Face Hub docs, "User access tokens" |
| Current releases: `torch` 2.15.0, `transformers` 5.27.0, `datasets` 5.2.0, `huggingface_hub` 2.7.0, `safetensors` 0.8.0. CPU builds of `torch` install from `https://download.pytorch.org/whl/cpu`. `actions/cache` is at `v6`. | PyPI; `uv sync` in `ml/train`; tags of the action's repository |

### Data terms for the fine-tuned model

Parth decided on 11 December 2026 that Mixat, Casablanca, SADA and text to
speech audio are all used for this non-commercial hackathon entry. This table
records what each licence says, read in plain words. It is not legal advice.

| Data | Licence | Training a model for a non-commercial entry | Keeping the checkpoint in a private Hugging Face repo | Serving it from Modal in a public demo |
| --- | --- | --- | --- | --- |
| Mixat (`sqrk/mixat-tri`) | CC BY-NC-SA 4.0. The project page adds that the podcasts were used with the hosts' permission, for research purposes. | Allowed. Credit Mixat and cite both papers. | Allowed. Nothing is shared. | Allowed while the demo is non-commercial, with credit. If the weights were ever shared, they would have to carry the same licence. |
| Casablanca (`UBC-NLP/Casablanca`) | CC BY-NC-ND 4.0 | Allowed for private use. "No derivatives" forbids sharing adapted material, not making it. | Allowed. Nothing is shared. | Not settled. A demo hands out neither the audio nor the weights, only captions of what visitors say. Whether a model counts as adapted material is not settled law. The safe line: never publish weights trained on Casablanca. |
| SADA (`sdaiancai/sada2022`) | CC BY-NC-SA 4.0 | Allowed, with credit. | Allowed. | Allowed while the demo is non-commercial, with credit. |

All three licences are non-commercial. Prize money or a later commercial
product would need permission from the owners of each dataset. The terms of
the text to speech voices are recorded by the thread that owns `ml/heritage`.

### Web app clip mode

| Fact | Source |
| --- | --- |
| A Vercel Function accepts a request body of at most 4.5 MB by default. A 20 MiB limit is in public beta and needs the Pro plan. So audio goes from the browser straight to the speech service. | Vercel docs, "Functions limitations", section "Request body size" |
| A Git branch gets the fixed preview address `<project>-git-<branch>-<scope>.vercel.app`. A slash in the branch name becomes a hyphen. | Vercel docs, "Accessing Deployments through Generated URLs" |
| With Standard Protection, the default, every address except the production domain asks for a Vercel login. | Vercel docs, "Deployment Protection" |
| The Hobby plan allows one firewall rate limit rule per project, keyed by IP address, with a window of at most 10 minutes. | Vercel docs, "WAF Rate Limiting", table "Limits" |
| Vercel Blob on the Hobby plan includes 1 GB of storage and 10 GB of transfer a month, and stops instead of charging beyond that. | Vercel docs, "Vercel Blob usage and pricing" |
| `rawi.vercel.app` is in use by someone else. `rawi-captions.vercel.app` was free. | HTTP requests from the sandbox, 11 December 2026 |
| OpenAI's lowest cost current text model is `gpt-6-luna`: 0.10 US dollars per million input tokens and 0.50 per million output tokens. It supports the Responses API, structured outputs and `reasoning.effort` set to `none`. | OpenAI docs: models page, `gpt-6-luna` model page, pricing page |
| The Responses API takes structured output as `text.format` with `type: "json_schema"`, a `name`, a `schema` and `strict: true`. | OpenAI docs, "Structured outputs" guide |
| OpenAI can enforce a hard monthly spend limit on an organization, a project or a single API key. Requests over it get a 429. Enforcement is not instant, so spend can go slightly over. | OpenAI docs, "Spend limits" guide |
| The speech service refuses a real M4A file labelled `audio/x-m4a` with 415 and accepts the same bytes labelled `audio/mp4`. | Test against the stub service with an AAC file made with PyAV |
| Mixat is by Maryam Khalifa Al Ali and Hanan Aldarmaki (SIGUL workshop at LREC-COLING 2024). | https://h-aldarmaki.github.io/mixat |

## Not verified yet

| Question | Owner |
| --- | --- |
| Whether Colab offers the RTX PRO 6000 (96 GB) runtime on Parth's plan. Third-party write-ups from November and December 2026 say it exists as the "G4" runtime and has been limited to Colab Pro+ since August 2026. Google's own pages could not be read from the sandbox. The bake-off does not depend on it: every candidate fits on a 16 GB GPU. | Parth, by looking at the runtime picker |
| The live calls to OpenAI `gpt-transcribe` and Gemini `gemini-3.5-transcribe`, and loading the gated Cohere Arabic model. The code follows the current docs and model card and is tested against stand-in clients, but no keys or gated access exist in the sandbox. Sending audio inline to `gemini-3.5-transcribe` is documented as supported, but the doc sample that shows inline audio uses another Gemini model. | First Colab run |
| In the handful of Casablanca clips looked at so far, the references write the word "and" as a separate word where models attach it to the next word. If that holds across the split it raises WER for every model in the same way. Check it on the full transcripts, then decide whether the normaliser should join it. | Parth and the eval thread, after the first full run |
| Peak GPU memory and time per step of a full fine-tune of each base on the Colab GPU, writing 26 GB checkpoints to Google Drive, and a push to the private scratch repo with a fine-grained token. The code is tested end to end on tiny models with a stand-in for the Hub. | Parth's first run of the early check in `ml/notebooks/train.ipynb` |
| A real deploy of `services/asr` to Modal, and a WebSocket session through Modal. Both are checked by the deploy workflow the first time it runs with the Modal secrets in place. | Thread C |
| How an iPhone labels a voice memo picked in Safari. The page accepts `audio/x-m4a`, `audio/m4a`, `audio/mp4` and a blank label with an `.m4a` name, but no iPhone was at hand. Android Chrome and iPhone Safari were not run in CI either: the browser tests use Chromium with a phone sized screen. | Parth, on his iPhone on Sunday 13 December |
| Loading a fine-tuned checkpoint from a private Hugging Face repo at a pinned revision, and scoring the heritage test set on a GPU. Both are tested in the sandbox against stand-ins for the model libraries and with a fake voice. No checkpoint exists yet and the sandbox has no GPU. The steps in `ml/notebooks/README.md` for copying a full commit ID from the Hugging Face website are written from memory of the site, not from a walk through it. | First run of `ml/notebooks/score.ipynb` on Colab |
| The heritage set in `ml/heritage`: no live Azure call has been made from the cloud sandbox, which has no key. The request follows the docs above and is tested against a stand-in. The sentences are written in Emirati wording by the project and have not been checked by a native speaker. The portal click steps in `ml/heritage/README.md` are from the docs, not from a walk through the portal. | First Colab run, and a native speaker if one can be found |
