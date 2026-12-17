# Rawi

Rawi (راوي) captions Emirati Arabic speech, translates each line and
explains Al Dhafra heritage terms. A speaker can keep their story as a Voice
card under their own name. It is a speech model fine-tuned on Emirati
dialect with an installable web app (PWA) around it.

It is Parth's solo entry for the TATWEER Hackathon, Track 2: Community. The
proof for judges is a benchmark showing that general speech AI mishears
Emirati dialect and Rawi does better, plus a people test: on Tuesday 15
December 2026 three testers who speak Emirati Arabic used the live app on
their own iPhones.

## Dates that are pass or fail

- Tuesday 15 December 2026: a working core tested with at least 2 real people.
- Saturday 19 December 2026: final submission.

Judging is on 21 to 23 December 2026. If Rawi reaches the top 10, Parth
presents it in person in Liwa on Saturday 26 December 2026, with the stage
script in `docs/demo-script.md`. The live app must keep working until then.

Speed matters, but a broken foundation costs more than a slow one.

## Rules for every thread

1. Never use em dashes in any file, comment, commit, PR or message.
2. Never add AI attribution of any kind: no co-author trailers, no
   "generated with" lines, no badges, in commits, PRs, code or docs. Write
   commits and PRs in Parth's voice and describe only the change.
3. Never push to main. Work on a branch and open a PR. Only Parth merges.
4. Commit and push your branch often. The sandbox can pause and lose
   uncommitted work.
5. Never commit secrets. Never ask Parth to paste a key into a chat. Tell him
   the secret's name and where to store it.
6. Never use the Mixat test split or the Casablanca Emirati test split
   (Hugging Face `UBC-NLP/Casablanca`, config `UAE`, split `test`) to train,
   tune or choose a model. For models, they are used for scoring only.
   The test splits are never used to train, tune or pick between
   checkpoints. The one final test scoring of the frozen winner against
   version 0 is the go or no-go check and nothing else.
   Playing a few chosen test clips back in the app and in the people test is
   allowed. Once a clip is chosen for playback it must never inform a
   training or tuning decision.
7. Check facts against current documentation before building on them,
   especially model IDs, library versions and dataset access. If something
   in the brief is wrong or out of date, say so and propose the fix instead
   of working around it silently. Record what you verified in
   `docs/research.md`.
8. The design in `docs/design` is the source. Follow it exactly: its
   tokens, shared components, logo, motion and language rules. Do not invent
   a visual design. If a screen needs something the design system does not
   have, ask the design thread through the coordinator.
9. Test before calling anything done, and say what was tested and what was
   not.
10. `docs/contract.md` is the agreement between the web app and the speech
    service. It changes only through a PR that updates the contract and both
    sides together.
11. One thread per area: `services/asr`, `ml` and `eval`,
    `packages/glossary`. Several threads work in `apps/web` at the same
    time, each owning the folders that `docs/plan.md` names for it. The
    shared components (`apps/web/components/ui`), the design tokens
    (`apps/web/design`), the global styles and the interface text
    (`apps/web/i18n`) are changed only by the design thread. Do not edit
    another thread's folders. Ask the coordinator instead.
12. Parth is a beginner with some of these tools. Give him numbered steps and
    exact names, with no assumed knowledge.
13. Training is over. The speech model and the live speech service stay
    frozen. Do not unfreeze, redeploy or change them.
14. Never invent people, quotes, listener counts or statistics. Examples are
    labelled as examples.
15. No test calls the live speech service or OpenAI. Tests use the stand-in
    server and saved captions.

## Definition of done

A change is done when all of these are true:

- Tests are written and passing.
- Lint and type checks are clean.
- CI is green on the PR.
- The review thread has approved the PR.

## Layout

| Path | What lives there |
| --- | --- |
| `apps/web` | Next.js App Router app with TypeScript, Tailwind and PWA support. Routes: `/` (Welcome), `/home`, `/clip`, `/story/[id]`, `/word/[id]`, `/search`, `/more`, `/listen`, `/card/new`, `/card/[id]`, `/majlis`, `/stage/[roomId]`, `/passport`, `/study`, `/results`. `lib/app/screens.ts` says which screens the app links to. |
| `apps/web/components/ui` | The shared components of the design system. Every one is shown in every state on `/gallery`, which nothing in the app links to. |
| `apps/web/design` | `tokens.ts`, the single source of every colour, type style, space and motion value, and the logo geometry. |
| `apps/web/i18n` | All interface text in English and Arabic, and the language switch. |
| `services/asr` | The speech service: Python, FastAPI, deployed on Modal. |
| `packages/glossary` | `glossary.json` with the Al Dhafra heritage terms, and its JSON schema. |
| `ml` | Colab notebooks in `ml/notebooks` that launch scripts in `ml/scripts` and the fine-tuning pipeline in `ml/train`. |
| `eval` | The `rawi_eval` Python package: Arabic text normaliser and metrics (WER, CER, heritage term accuracy), with pytest tests. |
| `supabase` | SQL migrations. |
| `docs` | `contract.md`, `plan.md`, `research.md`, `benchmark.md`, `demo-script.md`. |
| `docs/design` | The design system: overview, logo, motion, components, languages, generated `tokens.json` and the logo files. |
| `scripts` | Repo tooling, including the hygiene check that CI runs. |
| `.github/workflows` | CI. |

## Commands

The web app uses pnpm. Python projects use uv. Run these from the repo root
unless a line says otherwise.

```bash
# Web app
pnpm install
pnpm dev          # local server on http://localhost:3000
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm design:build # design/tokens.ts to the CSS variables and docs/design/tokens.json
pnpm design:icons # the favicon, app icons and logo files, drawn from the mark

# Python lint and format, for every Python file in the repo
uvx ruff@0.17.6 check .
uvx ruff@0.17.6 format .

# Python tests, one project at a time
cd eval && uv run pytest
cd packages/glossary && uv run pytest
cd services/asr && uv run pytest
cd ml && uv run pytest
cd ml/train && uv run pytest
uvx pytest@9.2.0 scripts/tests

# The same hygiene check CI runs on a PR
python3 scripts/check_hygiene.py --base origin/main
```

## Things that are easy to get wrong

- The web app runs Next.js 16.5, which differs from older versions in
  routing types, caching and config. Read the matching guide in
  `apps/web/node_modules/next/dist/docs/` before writing web code.
- `cacheComponents` is on. A page that reads request data such as
  `searchParams` or cookies must do it inside a `Suspense` boundary. So must
  a page that reads `params`, unless `generateStaticParams` lists its values.
  See "With Cache Components" in
  `apps/web/node_modules/next/dist/docs/app/api-reference/file-conventions/dynamic-routes.md`.
- Stay on TypeScript 5. `eslint-config-next` does not support TypeScript 7
  yet.
- Each Python project has its own `pyproject.toml` and `uv.lock`, so threads
  do not collide on one lock file. Shared lint settings are in `ruff.toml`.
- In Python source, write special characters by name, for example
  `"\N{EM DASH}"`, so the hygiene check and reviewers can see them.
- Datasets, audio files and model weights never go into git.
- A merge to main publishes https://rawi-captions.vercel.app at once.
