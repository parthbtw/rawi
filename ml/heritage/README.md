# ml/heritage

A small speech set rich in Al Dhafra heritage terms. The public test sets
hold almost no glossary terms (6 in the Mixat test references, 19 in the
Casablanca Emirati test references), so heritage term accuracy cannot be
measured on them. This set exists to measure it.

**The set is synthetic. The sentences were written for this project and
voiced by text to speech. They have not been checked by a native speaker.**
Say so wherever a number from this set is shown.

## What it can and cannot show

- It can show whether a model writes a heritage term correctly when it is
  spoken clearly in a sentence.
- It cannot show how well a model handles Emirati pronunciation. The voices
  read the text as written, in a fairly standard accent. The Emirati part is
  the wording of the sentences.
- Word error rate on this set is not comparable with Mixat or Casablanca.
  The number to report is distinctive terms matched out of total.

## Files

| File | What it is |
| --- | --- |
| `test_manifest.jsonl` | The test set: 156 sentences, one voice each. Frozen. |
| `test_manifest.sha256` | SHA-256 of the test manifest. A test fails if the manifest changes. |
| `train_manifest.jsonl` | Extra training data: 174 other sentences, three voices each, 522 clips. |
| `voices.json` | The voices of each set. |

Each manifest line is one sentence:

```json
{"id": "ht-001", "text": "<the sentence>", "voices": ["ar-AE-FatimaNeural"]}
```

One sentence spoken by one voice is a clip. Its id is the sentence id, two
underscores and the voice, for example `ht-001__ar-AE-FatimaNeural`.

## Rules the tests enforce

- Every sentence holds at least one distinctive glossary term whose entry
  is verified. Distinctive is the glossary's own flag, set by the glossary
  thread. Entries marked `needs_review` are not used.
- No sentence is in both sets, compared after the scoring normalisation.
- No voice is in both sets. The test set uses the two UAE voices of Azure
  Speech. The training set uses ten voices from Oman, Qatar, Kuwait, Bahrain
  and Saudi Arabia.
- The test manifest never changes once made. To add test sentences, make a
  new, separately named set.

Both sets cover all 87 verified distinctive terms of the glossary as it was
on 11 December 2026.

## Where the audio lives

Audio is never stored in git. The notebook saves it to Google Drive:

```
MyDrive/rawi/heritage/ABOUT.txt
MyDrive/rawi/heritage/test/<clip id>.wav
MyDrive/rawi/heritage/test/index.jsonl
MyDrive/rawi/heritage/test/provider.json
MyDrive/rawi/heritage/train/<clip id>.wav
MyDrive/rawi/heritage/train/index.jsonl
MyDrive/rawi/heritage/train/provider.json
```

The files are 24 kHz mono WAV. `index.jsonl` lists every saved clip of the
set with its sentence, voice, provider, length and SHA-256. `provider.json`
records which text to speech provider voiced the folder. A run with another
provider is refused, so the test tones of a dry run can never be kept as
speech. A folder that holds clips but no `provider.json` is refused too.

Running the notebook again only voices what is missing. A clip is kept when
the index says it was voiced from the sentence as it reads now. If a training
sentence is corrected, its clips are voiced again on the next run, so the
audio and the sentence in the index always belong together.

## One time setup: the Azure Speech key

The voices come from Microsoft Azure Speech. Its free tier covers this set:
it allows 500,000 characters a month, and both sets together are about
23,000. The key is a secret. It goes into Colab's secrets panel and nowhere
else.

1. Get an Azure account. Students can use
   https://azure.microsoft.com/free/students with a university email, which
   needs no card. Otherwise use https://azure.microsoft.com/free.
2. Open https://portal.azure.com and sign in.
3. In the search bar at the top type `Speech` and choose "Speech services".
   Press "Create".
4. Fill in the form:
   - Subscription: the one offered.
   - Resource group: press "Create new" and name it `rawi`.
   - Region: `UAE North` if the list offers it. Some subscriptions, such as
     Azure for Students, do not. Then pick any region the list offers, for
     example `Central India`. The region does not change the voices or the
     sound. See "Which region" below.
   - Name: any free name, for example `rawi-speech-` followed by a few
     letters of your own.
   - Pricing tier: `Free F0`.
5. Press "Review + create", then "Create". Wait for "Your deployment is
   complete" and press "Go to resource".
6. In the left menu open "Keys and Endpoint". Copy "KEY 1". Note the value
   under "Location/Region". For UAE North it is `uaenorth`, for Central
   India it is `centralindia`.
7. Open the notebook in Colab (steps below), click the key icon in the left
   sidebar, and add two secrets with "Notebook access" switched on:

   | Name | Value |
   | --- | --- |
   | `AZURE_SPEECH_KEY` | KEY 1 from step 6 |
   | `AZURE_SPEECH_REGION` | The region from step 6, for example `uaenorth` or `centralindia` |

The portal's labels change from time to time. If a label differs, look for
the nearest match. If the free tier is refused because the subscription
already has one free Speech resource, choose `Standard S0`. The whole set
then costs well under one US dollar.

### Which region

The region is only where the Speech resource lives. The twelve voices of
this set are standard neural voices, and the Azure docs list Central India
(`centralindia`) and UAE North (`uaenorth`) among the regions that serve
standard neural voices. Only voices in preview are limited to a few
regions. The key works only with the region of its own resource, so
`AZURE_SPEECH_REGION` must be the region of the resource the key came from.

The run itself is the last check. It voices the test set first, which uses
the two UAE voices. If a voice were not offered in the region, the run stops
after five failed clips in a row and names them. Nothing is lost: saved
clips stay, and the next run carries on from the first missing clip.

## Make the audio

1. Go to https://colab.research.google.com, choose File, then Open notebook,
   then the GitHub tab. Type `parthbtw/rawi`, pick the branch `main` and
   click `ml/notebooks/heritage.ipynb`.
2. Choose Runtime, then Run all. No GPU is needed.
3. Allow Google Drive when Colab asks.
4. Leave the tab open. On the free tier Azure allows 20 requests a minute,
   so the test set takes about 9 minutes and the training set about 30.
5. The last cell plays the first three test clips. Listen to them.

If Colab disconnects, choose Run all again. Clips that are already saved are
not requested again. To voice only the test set first, change `SETS` in the
setup cell to `"test"`.

## Commands

```bash
cd ml/scripts

# Check the manifests: frozen test set, distinctive terms, nothing shared
python -m rawi_heritage check

# Voice both sets into a folder (needs the two Azure secrets as environment
# variables)
python -m rawi_heritage generate --out <folder>

# Dry run with a fake voice: no key, no network
python -m rawi_heritage generate --out <folder> --provider fake --limit 3
```

## Scoring a model on the test set

Once the test audio is on Drive, `ml/notebooks/score.ipynb` scores a model
on it: first the unchanged baseline, called version 0, and later the frozen
fine-tuned checkpoint on the same clips. The steps are in
`ml/notebooks/README.md`. The number to report is distinctive heritage terms
as matched out of total, under one metric version for both models, with the
label that the set is synthetic and not checked by a native speaker.

```bash
cd ml/scripts
python -m rawi_bakeoff run --results-dir <results folder> \
    --models cohere-transcribe-2 --datasets heritage_test \
    --heritage-audio <the folder that holds test/>
```

Only the `test` folder is read for scoring. The training audio is never
scored and the test audio is never trained on.
