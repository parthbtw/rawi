# rawi

Rawi: Emirati speech captioning for Al Dhafra heritage

Rawi (راوي) captions Emirati Arabic speech, translates each line to English
and explains Al Dhafra heritage terms, then saves the story under the
speaker's name. It is a solo entry for the TATWEER Hackathon, Track 2:
Community.

## Layout

| Path | What lives there |
| --- | --- |
| `apps/web` | The installable web app (Next.js, TypeScript, Tailwind). |
| `services/asr` | The speech service (Python, FastAPI, Modal). |
| `packages/glossary` | The Al Dhafra heritage glossary and its schema. |
| `ml` | Colab notebooks and the scripts they launch. |
| `eval` | Arabic text normaliser and benchmark metrics. |
| `supabase` | Database migrations. |
| `docs` | The contract, plan, research log, benchmark and demo script. |

Start with [CLAUDE.md](CLAUDE.md) for the project rules and commands, and
[docs/contract.md](docs/contract.md) for the agreement between the web app
and the speech service.
