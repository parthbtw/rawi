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
| A deployed web function is served at `https://<workspace>--<label>.modal.run` according to the docs. The real address also carries a region, in the form `https://<workspace>--<label>.<region>.modal.run`. The service uses the label `rawi-asr`. | Modal docs, guide "Web Function URLs"; the URL printed by the deploy on 10 December 2026 |
| GitHub Actions deploy with `modal deploy` and the environment variables `MODAL_TOKEN_ID` (starts with `ak-`) and `MODAL_TOKEN_SECRET` (starts with `as-`). Tokens are made at `modal.com/settings/tokens`. | Modal docs, guide "Continuous deployment" and reference "modal.config" |
| `modal.Image.uv_sync()` builds the image from `pyproject.toml` and `uv.lock`. It exists since Modal 1.1.0. | Docstring in `modal` 1.7.0 |
| PyAV 19.0.2 (`av`) needs Python 3.12 or newer, so `services/asr` now needs Python 3.12. Its wheel carries FFmpeg with decoders for every audio type in the contract (WAV, WebM and Ogg with Opus, MP3, MP4 with AAC, FLAC). | PyPI; decoding each type in the service tests |
| Starlette 1.10 runs its test client on `httpx2` (2.18.1) and warns that plain `httpx` is deprecated for it. The service tests use `httpx2`. | Warning text in Starlette 1.10.0; PyPI |
| uvicorn 0.56.0 and websockets 17.4 are the current releases. They are used for local runs and the smoke check. | PyPI |

### Real model in the speech service (11 December 2026)

| Fact | Source |
| --- | --- |
| Version 0 is `CohereLabs/cohere-transcribe-2.0`: Apache 2.0, not gated, not private, about 2.15 billion parameters, `model_type` `cohere_asr_v2`, weights in one 4.29 GB `model.safetensors`. The commit pinned for version 0 is `e317dfd3fbb332e2478a9d8f6672a5a73731ce6b`. The commits since 7 December change only the README. | Hugging Face API and file list |
| The 2.0 models give word timestamps: `model.generate(..., return_alignment_logits=True)`, then `processor.align_word_timestamps(texts, alignment_logits, attention_mask, language="ar", audio_chunk_index=...)`. It returns one item per clip with `chunks` of `{"text", "timestamp": (start, end)}`. It needs `torchaudio`. Cohere measured the timing on English, French and Dutch only, not Arabic. | Model card; ran the 2.0 Nano model on CPU |
| The processor cuts audio longer than about 35 seconds at quiet points, and `audio_chunk_index` puts the pieces back in order, also for timestamps. | Model card; a 36.7 second and a 300 second clip through the 2.0 Nano model |
| The 2.0 Nano model returned no text for 5 seconds of silence and for 5 seconds of low noise. The full model is expected to behave the same; the deploy check proves it for silence on every deploy. | Ran on CPU |
| Whisper word timestamps work through the `transformers` pipeline with `chunk_length_s=30` and `return_timestamps="word"`. Whisper tiny invented a long run of repeated words for silence and for noise, so the service never sends a clip without speech to the model. | Ran `openai/whisper-tiny` on CPU with `transformers` 5.27.0 |
| `openai/whisper-large-v3` is Apache 2.0 and not gated. | Hugging Face API |
| The model packages that work together: `torch` 2.15.0, `torchaudio` 2.11.1, `transformers` 5.27.0, `huggingface-hub` 2.7.0. Both small models load and transcribe with exactly the locked set in `services/asr/uv.lock`, without `sentencepiece`. | Installed the locked `model` group and ran `tests/test_real_models.py` |
| Real speech for checks without committing audio: the Cohere model repo holds FLEURS Arabic clips (CC BY 4.0, 16 kHz mono WAV) under `tests/audio`, with reference texts in `tests/samples.json`. The checks download two of them at the pinned commit and verify their SHA-256. | Hugging Face file list; downloaded both and compared hashes |
| FFmpeg's own mix from stereo to mono makes two equal channels about 1.4 times louder. The service averages the channels itself. | A test with a stereo WAV |
| Using a GPU on Modal needs a payment method on file. GPU types are chosen by name, for example `gpu="L4"`. | Modal docs, guide "GPU acceleration" |
| Modal prices: L4 $0.000206 per second, T4 $0.000150, A10 $0.000275, CPU $0.0000131 per core per second, memory $0.00000222 per GiB per second. The Starter plan includes $30 of credits a month. One warm container with an L4, 2 cores and 8 GiB is about $0.90 per hour. | modal.com/pricing, read 11 December 2026 |
| `Function.update_autoscaler(min_containers=1)` keeps one container running without a redeploy. The next deploy resets it. `scaledown_window` can be 2 seconds to 60 minutes and defaults to 60 seconds. | Modal reference `modal.Function`; guide "Cold start performance" |
| `Image.uv_sync(groups=[...])` installs a dependency group, and `Image.run_function(..., secrets=[...])` runs a function while the image is built, which is how the weights get into the image. A Modal usage limit is set on the Usage and Billing page. | Signatures in `modal` 1.7.0; Modal guides "Secrets" and "Budgets" |
| Measured on Modal on 11 December 2026 (app `rawi-asr-dev`, `CohereLabs/cohere-transcribe-2.0` at `e317dfd3`, one L4, locked packages with CUDA 13 libraries from PyPI): the model loads in bfloat16 and word timestamps work on the GPU. Cold start (`GET /health` with no container running) 19.3 and 18.7 seconds. A 30 second clip: 1.7 seconds warm, 4.2 seconds as the first clip after a cold start, 21.7 seconds sent to a sleeping service. A 300 second clip: 5.6 seconds warm. 8 clips of 300 seconds sent together: last answer after 50.8 seconds. The image build (packages plus 4.3 GB of weights) took under 2 minutes. So a warm service does not reach the 150 second request limit and the 300 second clip limit in the contract stays. | Deploy workflow run 48874873920 and `measure_speed.py` run against the test copy |
| A cold start of the same model is not always that fast. Timed with `GET /health` on 11 and 12 December 2026: 19.3, 18.7, 30.8, 22.9 and 18.9 seconds, but also about 2 minutes on the test copy (23:29 UTC, the check step of deploy run 48898170371) and over 4 minutes on the live app (a clip sent at 23:37:34 UTC got no answer in 145 seconds, `GET /health` sent at 23:40:07 got none in 100 seconds, and `GET /health` at 23:41:57 answered in 0.4 seconds, so the app gave no answer for 4 minutes 13 seconds). Nothing was deployed to the live app in that time, the test copy answered within a second at the same moment, and Modal's status page reported all systems operational. A live cold start timed during a deploy of the test copy took 22.9 seconds, so the slow start was not caused by that. The cause was not found from outside Modal. A cold start over 150 seconds makes a browser upload fail, because Modal answers with a redirect that a CORS call cannot follow. | Requests to both apps; https://status.modal.com on 11 December 2026 |
| Cohere Transcribe 2.0 at `e317dfd3` can leave words out, or time a word far too early, next to a long silence in the middle of a clip. The first 2.6 seconds of one sentence at 0.2 of its level at 5 seconds, then faint noise, then a second sentence at 60 seconds, with three noise draws: the second sentence came back whole from 60.36 seconds once, without its first three words once (first line from 63.58 seconds), and once with its first word timed from 44.73 to 60.92 seconds. The faint phrase was not written in any of the three. | Three requests to the live app with generated clips, 12 December 2026; first seen on the test copy on 11 December |
| After `modal deploy`, the default `rolling` strategy lets containers of the version before keep answering until a container of the new version has finished its cold start. Seen on 11 December 2026: the old version answered `GET /health` for about 3 minutes 40 seconds after a deploy of the stub over a warm real model, and for about 3 minutes on the live app. With `modal deploy --strategy recreate` the old containers stop as soon as the new version is active and requests wait for the new container: a deploy of the real model over a warm stub that was being called every 15 seconds answered as the new version on the first call. A deploy that changes nothing is a no-op and starts no new version. | Modal docs, guide "Managing deployments" (`/docs/guide/managing-deployments`), section "Deployment strategies"; deploy workflow runs 48886405015, 48886512757, 48887920794 and 48888721611 |
| Cohere Transcribe 2.0 at `e317dfd3` sometimes times the first words of a clip inside a quiet lead before the speech. Seen on the dev copy on 12 December 2026: one FLEURS sentence placed at 200 seconds in a 295 second clip over faint noise came back with its first words at 188.9 seconds; the same clip with another noise draw was timed right; the effect did not depend on loudness. Over 80 clips (leads of 2, 5, 10, 30 and 60 seconds, two loudness levels, two noise levels, four noise draws) the first line started early in 2, both with leads of 10 seconds or more. The service now holds such words to the start of the speech, and only when two things are both true: the stretch before the first speech found by the loudness check is steady background (its loud and quiet moments differ by less than 4 dB), and the words the model put there are slower than one word per second. With that change the same 80 clips gave no early first line, and the 295 second clip came back at 200.7 seconds. The two conditions exist because the model also hears faint speech that the loudness check cannot see: a faint sentence at 1.5 seconds followed by a loud one at 17.5 seconds was timed right by the model, and a first version of the change without the conditions squeezed its 19 words into 16.3 to 17.55 seconds. With the conditions, in twelve such clips (the faint sentence at 0.05 to 0.65 of its level, noise of 0.002 and 0.01) no word was moved: ten came back with every line at the model's times, and in the two faintest the model wrote only the loud sentence. Two of the quiet clips of the 80 came back without their first half sentence, before and after the change; the model did not write those words at all. | Requests to the dev copy with generated clips; nothing from the model card covers this |
| `snapshot_download(repo, revision=..., allow_patterns=["folder/*"])` fetches only that folder of a repo, files in folders below it included, and returns the same snapshot path as a download of the whole repo. With `HF_HUB_OFFLINE=1` the same call with the same filter returns that path without a request. So a model that sits in a folder of a shared repo can be put into the image alone and loaded offline. | Run against `CohereLabs/cohere-transcribe-2.0` at `e317dfd3` with the filter `tests/*`, `huggingface-hub` 2.7.0, 12 December 2026 |
| Modal decides whether to build an `Image.run_function` layer again from the source code of the function, the contents of its `kwargs` and the global variables it refers to. The `env` of the step is not part of that. Seen on 12 December 2026 on the test copy: with the model named only in `env`, a deploy of `CohereLabs/cohere-transcribe-2.0` after a deploy of another model built no image, and the service answered 503 `model_unavailable` with `LocalEntryNotFoundError`, because the image still held the other model's weights. With the model id, revision and folder passed as `kwargs`, the same deploy built the image and loaded the model, a deploy of the other model built its own image, and a deploy of the first model after that loaded it again. | Modal SDK reference, `Image.run_function`; deploy runs 48971491957 (failed), 48971800642, 48972475786 and 48972629209 on the test copy |
| A fine-tuned checkpoint (step 800 of the first run of Cohere Transcribe 2.0, trained with noise off and only on clips that contain speech) does not stop writing for a long stretch without speech. On the test copy on 12 December 2026, one sentence followed by 60 seconds of silence took 11.5 seconds against 2.0 seconds for version 0, a 300 second clip that ends in 19 seconds of silence took 19 to 20 seconds against 5.6, and of eight such clips sent at once the eighth was cut off at Modal's 150 seconds. A quiet sentence after a wait of 30 or 60 seconds came back right in 0 of 8 clips against 6 of 8 for version 0; six came back as two invented words and one as a phrase repeated for 93 words. With waits of 2 to 10 seconds the same sentences were right in 11 of 12. Its word timestamps are sound: 1 line outside its sentence in 101 clips. | Requests to the test copy and, for version 0, to the live app, with generated clips (read sentences of standard Arabic over generated noise) |
| Cutting every stretch of steady background of 5 seconds or more down to a short pause before the model hears the clip removes those effects for both models. Same clips, same day: the checkpoint needed 2.0 seconds for the sentence with 60 seconds of silence and finished eight 300 second clips at once in 51 seconds; the quiet sentence after a long wait was right in 7 of 8 clips (version 0: 8 of 8, was 6); no line was outside its sentence in 101 clips for either model (was 1 in 101 for the checkpoint and 2 in 95 for version 0). Version 0 returned the sentence at 200 seconds of a 295 second clip at 200.5 seconds, and the clip with a long silence in the middle whole and on time in all three noise draws. A faint sentence that stands out from the noise by more than 4 dB is kept: version 0 still wrote it correctly. The cut has a cost for speech that does not stand out. With real voices (a Mixat playback clip, 20 seconds of generated noise, then a second Mixat playback clip with its speech set to a chosen level against the noise, sent to version 0 whole and with the cut already made), the second sentence came back the same with the speech 3 dB over the noise or louder (4 clips); at the level of the noise one of two clips lost the last words of its sentence; at 3 dB under the noise one clip lost its last words and the other the whole sentence in 2 of 3 noise draws; at 6 dB under it lost the whole sentence. Without the cut version 0 wrote every one of these sentences, with some wrong words at the two lowest levels. The checkpoint was not tried on these clips, and the 4 dB limit was not adjusted to them. | Requests to the test copy with both models, deployed from the branch of the change; for the real voices, requests to the live app (version 0) |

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
| Azure Speech can be created in Central India, with the region identifier `centralindia`. The text to speech REST page lists `https://centralindia.tts.speech.microsoft.com/cognitiveservices/v1` in its table of standard voice endpoints, under the note "Use this table to determine availability of neural voices by region or endpoint", next to `uaenorth`. The same page says "Voices and styles in preview are only available in a subset of regions". Checked on 11 December 2026, after the Speech resource had to be made in Central India because the student subscription did not offer UAE North. | https://learn.microsoft.com/en-us/azure/ai-services/speech-service/regions and https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech |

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
| Many Mixat train clips hold more speech than their transcript: the audio runs on after the transcript ends, or a second speaker is not written down. An unchanged small model transcribed all 3,604 usable train clips (123 of the 3,727 rows are too short, too long or empty). 752 clips (21 %, 2.6 of 9.0 hours) were flagged by the rule "at least 4 extra words and at least 25 % of the transcript". Over all clips the model inserted 26.5 % extra words; over the clips that were not flagged, 4.3 %. The same check on the Casablanca Emirati validation split flagged 2 of 813 clips. Flagged clips are left out of training and out of the dev slices. Training on them teaches a model to stop early. | `python -m rawi_train screen` with `CohereLabs/cohere-transcribe-2.0-nano`, unchanged, on training sources only |
| After the dev slices (300 Mixat, 163 Casablanca) and the left out clips, the full runs train on 2,552 Mixat clips (5.7 hours) and 648 Casablanca clips (0.8 hours). No transcript is longer than Whisper's 448 label tokens. | `python -m rawi_train prepare` run in the sandbox on both allowed splits |
| Google documents an upload limit of 750 GB per user in 24 hours for Workspace accounts. The page does not say whether personal accounts have the same limit. | Google Workspace admin help, "Storage and upload limits for Google Workspace" |
| The first full runs on the G4 (4 epochs, 800 updates, batch 16, dev scored 9 times) trained for 551 seconds with Cohere Transcribe 2.0 and 1,008 seconds with Whisper large-v3. One dev pass over the 463 dev clips took 9 to 18 seconds for Cohere and 23 to 41 seconds for Whisper. A best checkpoint holds the weights only: 8.6 GB for Cohere and 6.2 GB for Whisper. A finished run keeps one, and a run this short writes no resume checkpoint. The Cohere run improved its dev score six times, which makes six best checkpoints and about 52 GB written to Drive. | `run.json` and `metrics.jsonl` of both runs on Parth's Google Drive, and the size of `model.safetensors` there, read on 12 December 2026 |
| Colab's G4 runtime is an NVIDIA RTX PRO 6000 Blackwell Server Edition that reports 102 GB of memory. Colab had `torch` 2.14.1 (CUDA 13.0 build), `transformers` 5.27.1 and Python 3.13 after the notebook's install step. | Report of the early check in `ml/notebooks/train.ipynb`, run by Parth on Colab on 11 December 2026 |
| A full fine-tune of every weight fits on that GPU at batch size 16 with the longest clips training can meet (29.5 seconds): peak memory 67.6 GB for Cohere Transcribe 2.0 and 82.1 GB for Whisper large-v3. One forward and backward pass on clips of 8.6 seconds on average takes 0.30 seconds for Cohere and 0.70 seconds for Whisper, so one pass over the 3,200 training clips (200 updates) is about 1 minute and about 2.5 minutes before data loading and the weight update. | Report of the early check in `ml/notebooks/train.ipynb`, run by Parth on Colab on 11 December 2026 |
| A resume checkpoint is 25.6 GB for Cohere Transcribe 2.0 and 18.5 GB for Whisper large-v3, and writing it to the mounted Google Drive takes 80 and 59 seconds. Both bases resumed from it in a new process. The files pushed to the private scratch repo are 4.3 GB (bf16) and 3.1 GB (fp16), each pushed in under a minute with a fine-grained token that can write to the scratch repo and cannot reach the winner repo. | Report of the early check in `ml/notebooks/train.ipynb`, run by Parth on Colab on 11 December 2026 |
| `torch.load` with `map_location` set to a GPU also moves saved random number generator states to the GPU, and `torch.cuda.set_rng_state_all` raises "RNG state must be a torch.ByteTensor" for them. They have to be moved back to the CPU first. No CPU test run reaches that line. | The first early check run on Colab, 11 December 2026, and `torch/cuda/random.py` |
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
| A file in a public Vercel Blob store is served at `https://<store id>.public.blob.vercel-storage.com/<path>` with `access-control-allow-origin: *`, byte ranges and `cache-control: public, max-age=2592000` (30 days). So a page on another address can fetch a sample, and a changed sample needs a new file name. | Response headers of the uploaded sample, read from the sandbox on 11 December 2026 |
| On the live address `https://rawi-captions.vercel.app` the clip page opens, the sample loads from the Blob store, and `POST /api/translate` answers with English lines from `gpt-6-luna` in under 3 seconds. A call to that route from another origin gets 403. | Chromium with an iPhone sized screen and curl from the sandbox, 11 December 2026 |
| With version 0 live, the clip page at `https://rawi-captions.vercel.app/clip` shows `CohereLabs/cohere-transcribe-2.0` as the model, captions the 19 second sample in under 3 seconds with English lines and tappable heritage terms, and captions a 24.5 MB upload (at most 150 seconds of audio) in about 10 seconds. The service gives the same captions for the same clip on a second call. | Chromium with an iPhone sized screen, `e2e/deployed.spec.ts` and curl from the sandbox, 11 December 2026, on a service that was already awake |
| In the Mixat test split (1,585 clips) the glossary matcher finds a term in 9 clips of 6 to 30 seconds, and none of them is a heritage use: `تمر` is the verb "passes", `ليف` is English "leave", `ابل` is "Apple". So Mixat samples show real speech, and a tappable heritage term has to come from the synthetic heritage clips. On the clip page such words are still underlined as terms. | Text columns of `sqrk/mixat-tri` at revision `ea2f4bb`, scanned from the sandbox with `rawi_eval`, 11 December 2026 |

## Not verified yet

| Question | Owner |
| --- | --- |
| The live calls to OpenAI `gpt-transcribe` and Gemini `gemini-3.5-transcribe`, and loading the gated Cohere Arabic model. The code follows the current docs and model card and is tested against stand-in clients, but no keys or gated access exist in the sandbox. Sending audio inline to `gemini-3.5-transcribe` is documented as supported, but the doc sample that shows inline audio uses another Gemini model. | First Colab run |
| How long Colab takes to upload a 26 GB checkpoint to Google Drive after the file is complete on the Colab disk. The pipeline keeps the checkpoint before the newest one for ten minutes and falls back to it when the newest is not whole. Ten minutes is a guess until the early check report shows the real save time. | Parth's first full run |
| A real deploy of `services/asr` to Modal, and a WebSocket session through Modal. Both are checked by the deploy workflow the first time it runs with the Modal secrets in place. | Thread C |
| How an iPhone labels a voice memo picked in Safari. The page accepts `audio/x-m4a`, `audio/m4a`, `audio/mp4` and a blank label with an `.m4a` name, but no iPhone was at hand. Android Chrome and iPhone Safari were not run in CI either: the browser tests use Chromium with a phone sized screen. | Parth, on his iPhone on Sunday 13 December |
| Loading a fine-tuned checkpoint from a private Hugging Face repo at a pinned revision, and scoring the heritage test set on a GPU. Both are tested in the sandbox against stand-ins for the model libraries and with a fake voice. No checkpoint exists yet and the sandbox has no GPU. The steps in `ml/notebooks/README.md` for copying a full commit ID from the Hugging Face website are written from memory of the site, not from a walk through it. | First run of `ml/notebooks/score.ipynb` on Colab |
| The heritage set in `ml/heritage`: no live Azure call has been made from the cloud sandbox, which has no key. The request follows the docs above and is tested against a stand-in. The sentences are written in Emirati wording by the project and have not been checked by a native speaker. The portal click steps in `ml/heritage/README.md` are from the docs, not from a walk through the portal. | First Colab run, and a native speaker if one can be found |
| Whether each of the twelve voices of the heritage set is served from `centralindia`. The docs say standard neural voices are served there, but on 11 December 2026 the language support page did not show its table of voices when fetched, so the voices could not be checked one by one against a region. The list of voices a region serves comes from the voice list call of the REST API, which needs the key. The run stops after five failed clips in a row and names them. | First run of `ml/notebooks/heritage.ipynb` |
