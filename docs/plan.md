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

## Round 3: who owns which folders

Several threads work in `apps/web` at the same time. Each one changes only
its own folders. Shared files (`docs/research.md`, `apps/web/package.json`,
the lock file, `apps/web/playwright.config.ts`) take small additions from
any thread. A thread that adds a new folder lists it here in the same PR.

| Thread | Owns |
| --- | --- |
| Design | `docs/design`, `apps/web/design`, `apps/web/components/ui`, `apps/web/i18n` (all interface text, in English and Arabic), `apps/web/app/gallery`, the global styles (`apps/web/app/globals.css`, `apps/web/app/design-tokens.css`), `apps/web/app/fonts`, the icons (`apps/web/app/icon.svg`, `apple-icon.png`, `favicon.ico`, `apps/web/public/icons`), and the fonts, language and icon parts of `apps/web/app/layout.tsx` and `apps/web/app/manifest.ts` |
| App screens | `apps/web/app/page.tsx`, `apps/web/app/(app)` (home, clip, story, word, search, more), `apps/web/app/clip`, `apps/web/app/story`, the offline page (`apps/web/public/offline.html`) and `apps/web/public/sw.js`, `apps/web/lib/app`, `apps/web/lib/stories` (the saved stories), `apps/web/scripts/save-stories.mjs`, `apps/web/components/app`, `apps/web/components/clip`, `apps/web/tests/app`, `apps/web/e2e/app.spec.ts` and `apps/web/e2e/clip.spec.ts` |
| Live captions | `apps/web/lib/live`, `apps/web/app/listen`, `apps/web/tests/live`, `apps/web/tests/listen`, `apps/web/e2e/live.spec.ts`, `apps/web/e2e/listen.spec.ts` |
| Majlis | `apps/web/app/majlis`, `apps/web/app/stage`, `apps/web/app/api/majlis`, `apps/web/lib/majlis`, `supabase/migrations/*majlis*`, `supabase/tests/majlis.test.sql` |
| Voice card | `apps/web/app/card`, `apps/web/app/cards`, `apps/web/app/api/cards`, `apps/web/lib/voicecard`, `apps/web/tests/voicecard`, `supabase/migrations/*cards*`, `supabase/tests/cards_*` |
| Word passport and glossary | `packages/glossary`, `apps/web/app/passport`, `apps/web/lib/passport`, `apps/web/tests/passport` |
| Study | `apps/web/app/study`, `apps/web/app/results`, `apps/web/lib/study`, `apps/web/tests/study` |

Other threads send new interface text to the design thread, which adds it
to both language files (the Majlis and study threads send theirs as
patches).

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
