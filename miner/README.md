# Package Release Intelligence (Telegraph miner)

Answers one kind of question: what changed in an npm package between two versions. Each breaking change, deprecation and security fix comes with a verbatim quote and a link to the release material it came from, plus the package's known advisories (OSV) and whether the upgrade fixes them. When nothing can be found, it says so instead of guessing.

The full spec is [specs/001-package-release-miner/spec.md](specs/001-package-release-miner/spec.md); the plan, data model and tasks sit next to it.

## Status (24 Nov 2026)

| | |
| --- | --- |
| Endpoint | `https://telegraph-pr-miner-n30sk.vercel.app` (Vercel production), processing version `p10` (23 Nov); `/api/health` ok with npm, GitHub, OSV and Redis |
| Telegraph | miner id 7314, slug `package-release-intel`, intent `QUESTION_ANSWERING_GENERAL`, `active`, floor price 0.02 USDC. Telegraph's catalogue lists it as registered on 17 Nov, when every miner on the node was re-registered |
| Traffic and payout | 145 requests served (Telegraph catalogue, 24 Nov). 0.944071 USDC accrued to the miner at published epoch 49 (`GET /v1/entitlements/miner/5083`), not claimed. Almost all of it is the team's own PR bot, so it is related-party, not independent demand |
| Score | **0, rank 11 of 17** at epoch 49 (24 Nov). On the old network it was rank 6, 0.9732 (9 Nov), measured with our own 30 questions in the pool. The cause of 0 is not known: the node was reset around 17 Nov, the pool is a new snapshot (570 rows, 6 submitters, 18 Nov), and the intent's judge is a general model. Telegraph's public API shows no per-question scores. Snapshot: [docs/telegraph/qa-scoring-2026-11-24.md](../docs/telegraph/qa-scoring-2026-11-24.md) |
| Benchmark | 67.1% of reviewed breaking changes found by word matching, 82.6% with matches counted by an LLM judge (target 80%); every quote checked against its source; 0 invented versions, dates or links ([bench/report.md](bench/report.md), [bench/judge-report.md](bench/judge-report.md)) |

Every step, with transactions and dates, is in [bench/network.md](bench/network.md). Submission evidence: [bench/evidence.md](bench/evidence.md).

## Miners-track submission

| Item | Where |
| --- | --- |
| Public endpoint | `https://telegraph-pr-miner-n30sk.vercel.app/api/answer` (only answers Telegraph: `X-Telegraph-Key`), `/api/health` is public |
| Registration YAML | [contracts/telegraph-miner.yaml](specs/001-package-release-miner/contracts/telegraph-miner.yaml) |
| Validation, registration tx, key install, wallets | [bench/evidence.md](bench/evidence.md), [bench/network.md](bench/network.md) (6 Nov) |
| Five sample requests with complete answers | [bench/samples/](bench/samples/), listed in [bench/evidence.md](bench/evidence.md) |
| Evaluation rows and provenance | 30 `preference_pair` rows signed by the payout wallet, 9 Nov ([bench/network.md](bench/network.md)) |
| Scoring and ranking | [Status](#status-24-nov-2026) above; snapshots in [docs/telegraph/](../docs/telegraph/) |
| Repeatable answer-quality test | `pnpm --filter ./miner bench` (40 reviewed cases, writes [bench/report.md](bench/report.md)); setup in [quickstart.md](specs/001-package-release-miner/quickstart.md) |
| Latency and failure behaviour | first answer p50 2.1 s, p95 9.8 s; repeat about 0.45 s; source outages answer `temporarily_unavailable` and are not billed ([Outcomes and billing](#outcomes-and-billing)) |
| Demo | the last part of the project demo, [docs/demo.mp4](../docs/demo.mp4) |
| Real use | the PR bot buys from 7314 on every post-cutoff upgrade: 12 repositories, 16 paid PRs merged by 22 Nov (2 team, 14 outside) ([evidence index](../README.md#evidence-index-every-repository-running-the-bot)) |

### Commercial summary

**Who buys it, and how often?** Agents that change code: dependency bots, coding assistants and
CI agents. Their models have a training cutoff, and npm packages ship breaking releases every week.
Every upgrade past the cutoff is a question this miner answers.

**What does it improve on?** A general web-search or LLM miner paraphrases or guesses. This miner
resolves the exact versions against the registry, reads the matching release notes, changelogs and
migration guides, and returns each change with a verbatim quote and its link. Every quote is
checked against the source, and versions, dates and links never come from a model. It says
`not_found` instead of inventing, and names every release it couldn't read.

**What works today, with proof?** Registered and active since 6 Nov. Real paid traffic comes from
our PR bot in 12 repositories, two of them run by outside developers. Benchmark: 100% of quotes
verified and 0 invented facts; recall of reviewed breaking changes is 67% (83% judged). In the
code-generation test of 22 Nov, our answer was the input that a code miner migrated zod 3 → 4
from (3 of 4 uses right; the miss led to `p10`).

**Why pay for it, and what's left?** 0.02 USDC per answer compared with an engineer reading release
notes. Repeats come from the cache, so a popular upgrade is answered once and sold many times.
Left before production: higher recall on messy release notes, PyPI, a dedicated package-release
intent (engine routing sends these questions to `WEB_SEARCH_GENERAL`, so buyers ask by id today),
and a score on the new network.

**How to try it, and who runs it?** `POST https://devnode.telegraphprotocol.com/engine/v1/ask/7314`
with `{"method":"GET","endpoint":"/answer","payload":{"query":"What changed in express from 4.21.0 to 5.0.0?"}}`
([USAGE.md](USAGE.md)), or install the PR bot. Run by the Telegraph PR Agent team
(@borodedamie, @lemind, @codexempire).

### Disclosure

- The same team runs this miner and the PR bot, its main buyer. Bot purchases from 7314 are
  related-party tests, and the two outside developers' purchases were paid from team wallets.
- The 30 evaluation rows are ours, signed by the payout wallet. The organizers allowed it on 9 Nov;
  the miner has no trained model and never reads them.
- The miner pays other Telegraph miners for model calls (AIWire 7413) from its own spend wallet.
- Testnet only: Ethereum Sepolia test USDC.

## Asking it

Through Telegraph, ask this miner directly by id:

```bash
# paid: x402 challenge, then payment (see the bot's IntelligenceClient in bot/src/x402.ts)
POST https://devnode.telegraphprotocol.com/engine/v1/ask/7314
{ "method": "GET", "endpoint": "/answer", "payload": { "query": "What changed in express from 4.21.0 to 5.0.0?" } }
```

Engine routing (`POST /engine/v1/ask` without an id) classified package questions as `WEB_SEARCH_GENERAL` on 6 Nov and sent them to another miner, so ask by id.

The origin itself only answers Telegraph: `GET /api/answer?query=…` needs the `X-Telegraph-Key` header, which is installed on the node against the slug. A missing or wrong key gets `401` and does no work. Locally, with the key from `miner/.env`:

```bash
KEY=$(grep '^MINER_API_KEY=' miner/.env | cut -d= -f2-)
curl -H "X-Telegraph-Key: $KEY" "http://localhost:3000/api/answer?query=What%20changed%20in%20zod%20from%203.23.8%20to%204.0.0%3F"
curl http://localhost:3000/api/health
```

How to call it as a buyer: [USAGE.md](USAGE.md).

Setup, tests and the benchmark: [specs/001-package-release-miner/quickstart.md](specs/001-package-release-miner/quickstart.md).

Live traffic: every answered request leaves one metrics record (what was asked, outcome, latency, LLM calls and cost, LLM items returned, kept and dropped by the quote check), kept in Redis as the newest 10,000 (from 11 Nov). `pnpm stats [--since 2026-11-11] [--json]` in `miner/` summarises them, with the Redis URL and token from `miner/.env.local`. Records do not hold the question text. Whether Telegraph passes on who asked is not known yet: `headerNames` lists the request headers it sends, without their values.

## A good question

Name the package, then the installed version, then the target, oldest first: "What changed in zod from 3.23.8 to 4.0.0?" or "Our app runs express 4.21.0; what breaks in 5.0.0?". The parser reads the word right before the first version as the package name, and more than two versions get `needs_clarification`.

## Outcomes and billing

| `outcome` | Meaning | Billed |
| --- | --- | --- |
| `found` | changes listed with quotes and sources; `coverage` says which releases were read | yes |
| `not_found` | no usable release material, the version does not exist (the closest published ones are named), or the range is larger than one answer reads (every release listed as not covered, `budget`; ask about a smaller range) | yes |
| `needs_clarification` | the package or versions are unclear | yes |
| `out_of_scope` | not a question about an npm package | yes |
| `temporarily_unavailable` | a required source was down; declared to Telegraph as a failure. Not used when only our own limits cut the answer short | no |

The answer text starts with a one-line count; from processing version `p8` (deployed 9 Nov) a `found` answer adds a "Key changes" line with the first five changes. The full list, coverage notes, advisories and sources follow. The JSON also carries `changes`, `security`, `coverage`, `sources` and `confidence`.

## Limits

The code defaults; each can be set by an env var (`ORIGIN_RATE_PER_MIN`, `MAX_CONCURRENT_COMPUTE`, `MAX_TIME_MS`, `MAX_MODEL_CALLS`).

- Questions up to 2,000 characters.
- 120 requests a minute at the origin, 4 first-time answers computed at once; the YAML declares 2 a second and 1,000 a day.
- A first-time answer has 20 seconds and, by default, at most one model call (0.01 USDC, paid from the miner's own spend wallet to an LLM miner on Telegraph; production uses AIWire, 7413, since 11 Nov, after 302 began answering with unrelated feeds on 10 Nov; production allows two calls, `MAX_MODEL_CALLS=2` and `MAX_MODEL_COST_USDC=0.02`, and sends at most 4,000 chars per call, `MAX_MODEL_INPUT_CHARS=4000`, under 7413's 8,000-char prompt limit). A release section longer than one call takes is sent cut short and reported `truncated`. Text the rules or the model did not read is reported as not covered. Releases not covered for the same reason are grouped in the text, for example `9.2.1–9.2.2 (budget, 2 releases)`; the JSON `coverage` lists each one. By default there is one call. Setting `MAX_MODEL_CALLS` above 1 splits a large jump over up to that many calls made side by side; `MAX_MODEL_COST_USDC` is shared by the calls made, so raise it with them (2 calls at 0.01 each need 0.02), or every call is refused as over its cap. A call that fails leaves its releases `upstream unavailable`, and that answer is kept for an hour only.
- npm and PyPI. npm sources: npm registry, GitHub releases, changelogs, migration guides (in the repository or on the package's own website), OSV. PyPI: see below.

## PyPI questions

Status on 1 Dec 2026: deployed to production from branch `002-pypi-release-answers` ([spec](specs/002-pypi-release-answers/spec.md)); the quickstart smoke checks pass there and a provisional benchmark against an unreviewed answer key is in [bench/pypi-prod-2026-12-01.md](bench/pypi-prod-2026-12-01.md). Known weakness: on long ranges the model budget leaves most releases "not covered (budget)" (Werkzeug 2.3.6 → 3.1.9: 1 of 19 covered), so those answers are partial. Not yet bought through Telegraph.

- **Ask** with a marker: `What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?` ("PyPI", "pypi.org" or "Python package"). Without a marker the question is npm, as before. Naming both npm and PyPI (or `package.json` and `pyproject.toml`) gets `needs_clarification`.
- **Or ask the way your tool writes it**: uv, Poetry, pip, Pipenv, PDM and Hatch commands and files are markers too, and their lines are read:
  - `I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?`
  - `poetry add werkzeug@~3.0.6 — we are on 2.3.8, what changes?`
  - `pyproject.toml: werkzeug = "~2.3" → upgrading to 3.0.6`
  - `uv.lock: name = "werkzeug" version = "2.3.8". What changes in 3.0.6?` (also `poetry.lock`, `pdm.lock`, `pylock.toml`, `Pipfile.lock` entries)
  - `requirements.txt: werkzeug[watchdog]==2.3.8; python_version >= "3.8" → 3.0.6` (extras and markers are ignored)

  A range (`>=3.0,<3.1`, `~=3.0.0`, `^3.0`, `~2.3`, `==3.0.*`) resolves to the **highest PyPI candidate satisfying it**: non-yanked, with files, pre-releases only when named or when nothing else fits. That is not what a package manager would install, which also depends on your Python version, platform and other dependencies. The bare word "pip" is not a marker (it is a package); `pip install` is. A package named like a tool (`uv`, `poetry`) is read as the package when a version follows it.
- **Not answered**: conda packages (`conda install`, `environment.yml`, conda-forge) and dependencies from git, a URL, a local path or a private index get `out_of_scope` with the reason.
- **Versions** the miner orders: one to three release parts (`3`, `3.1`, `3.1.2`), optionally with a pre-release (`rc1`, `b2`, `a`, `c`, `pre`, `preview`). Not supported: epochs (`1!2.0`), post releases (`.post1`, `-1`, `r1`), dev releases, local versions (`+x`) and four or more parts. Asking about one gives `out_of_scope` naming the rule, which is billed. A published release in that format is never guessed: it is listed in `coverage.unordered` as inside the range or "may be in range", and coverage becomes partial.
- **Sources**: PyPI's project JSON, the GitHub repository named in the project links (source, repository or code first), its releases, the first changelog found of `CHANGES.rst`, `CHANGELOG.rst`, `HISTORY.rst`, `NEWS.rst`, `CHANGES.md`, `CHANGELOG.md`, `HISTORY.md`, `CHANGES.txt`, `docs/changes.rst`, `docs/changelog.rst`, `docs/history.rst`, and OSV's PyPI records. A project with no GitHub link gets `not_found`.
- **Not read: changelogs that live only on a documentation site.** Django (docs.djangoproject.com), SQLAlchemy (docs.sqlalchemy.org), pydantic (pydantic.dev) and pytest (docs.pytest.org) publish their release notes there, so answers for them can be incomplete or `not_found`. That means the miner did not read those notes, not that none exist.
- **In the answer**: `request.fromResolved` / `toResolved` as PyPI spells them; change and coverage versions in a normalised form (`3.1.0`, `2.0.0-rc.1`), equal under PEP 440. Yanked releases and releases with no files are never assumed as the "from" version.
- npm answers and their cache entries are unchanged (a byte-for-byte regression test, `test/unit/npm-regression.test.ts`).
- Answers are cached by question, source content and processing version; a repeat is served from the cache. Within an hour of the last full check, a repeat skips the sources entirely (about 0.45 s end to end), so an edited release note or a new advisory can show up to an hour late.

## Wallets, payout and ownership

- Payout wallet (registered the miner, receives earnings): `0x74f2840C8A564F791f50aD76c38EF078258588dC`.
- Spend wallet (pays the model calls): `0xe131…02A1`.
- Payout, as measured on 9 Nov: the buyer pays the floor (0.02 USDC at today's demand), Telegraph keeps 2%, and the remaining 98% is swapped to MACHINA at the end of each epoch and credited to the miner, to be claimed to the payout wallet. Earned so far: 0.0196 USDC, as 0.00368 MACHINA, from one paid call (our own test). Read it with `GET https://devnode.telegraphprotocol.com/v1/entitlements/miner/5083`.
- The same team runs this miner and the PR bot in this repository (`bot/`). The bot's purchases from this miner are related-party tests, not independent demand. The 30 evaluation-pool questions uploaded on 9 Nov are signed by the payout wallet, so they are openly ours. The organizers confirmed on 9 Nov that this is allowed as long as the miner does not train on them; it has no trained model and never reads them.
