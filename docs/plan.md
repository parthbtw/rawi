# Plan

Today is Thursday 10 December 2026.

## Gates

| Date | Gate | Pass means |
| --- | --- | --- |
| Tuesday 15 December 2026 | Working core | The core works end to end and has been tested with at least 2 real people. |
| Saturday 19 December 2026 | Final submission | The entry is submitted to the TATWEER Hackathon, Track 2: Community. |

## How work is organised

- One thread per area: `apps/web`, `services/asr`, `ml` and `eval`,
  `packages/glossary`.
- One review thread reviews every PR before Parth merges. It checks
  correctness, the contract, the rules in `CLAUDE.md` and whether the tests
  really test the thing. It does not write features.
- Only Parth merges.

## Round 1

### Step 1: foundation (one PR)

- Repo layout and placeholder web routes.
- `CLAUDE.md` and the docs in this folder.
- `docs/contract.md`, the agreement between the web app and the speech
  service.
- CI on every PR.
- The `eval` package: Arabic normaliser, WER, CER and heritage term accuracy.

### Step 2: three threads (start once the foundation PR is merged)

| Thread | Area | Done means |
| --- | --- | --- |
| A: glossary | `packages/glossary` | About 150 verified Al Dhafra heritage terms, schema validation passing in CI, and a short report of how many are verified and which need Parth's review. |
| B: bake-off notebook | `ml` | A Colab notebook that scores the candidate models, unchanged, on the Mixat test split and the Casablanca Emirati test split with the `eval` package. It runs top to bottom on a small sample, and Parth has numbered steps to run it on Colab. |
| C: speech service stub | `services/asr` | A Modal app with FastAPI that implements `docs/contract.md` with fixed fake captions, tests for both endpoints, and a deploy workflow. After Parth adds the secrets and merges, a live URL and a curl command that proves it answers. |

## Later rounds (not started, not yet scheduled)

These are deliberately out of scope for round 1:

- The real web screens, built from Parth's designs.
- Translation of each caption line to English.
- Heritage term explanations in the captions.
- Live microphone captions.
- Study mode and the results screen.
- Fine-tuning scripts and the fine-tuned model.
- Supabase tables beyond the migration files the contract needs.

## Risks to watch

- Dataset access. Mixat and Casablanca may need terms to be accepted before
  download. Thread B confirms this first.
- The gated Cohere model needs access approved on Hugging Face.
- The 15 December gate needs 2 real people, so the core must be usable by
  someone other than Parth a day or two before.
