# Implementation Plan: PyPI release answers

**Branch**: `002-pypi-release-answers` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `miner/specs/002-pypi-release-answers/spec.md`

## Summary

Miner 7314 learns a second ecosystem. A question that names PyPI is resolved against PyPI's JSON API instead of the npm registry; everything after resolution (GitHub releases, changelogs, migration guides, extraction, excerpt verification, OSV, rendering, caching) is reused. Three gaps make that possible, plus two additions (1 Dec 2026): input adapters for every Python tool's question forms with constraint resolution (US5), and a bot inventory of Python repository layouts (US6, separate bot PR):

1. **Versions.** The miner orders versions with `semver`. Python uses PEP 440. Most real releases (`2.0.0`, `3.1`, `2.0.0rc1`) map one-to-one onto semver, so a small mapping (`pep440.ts`) turns them into semver for ordering and keeps the PyPI spelling for display. Versions that do not map (epochs, post, dev, local, four or more parts) are never guessed: a requested one gives `out_of_scope`; a published one is placed only as far as can be established (research R1), and coverage is partial if it is or may be inside the range. No new dependency in the miner.
2. **Registry record.** `pypi.ts` reduces the PyPI JSON to the same shape the rest of the miner reads from an npm packument (name, versions, publish times, latest, repository, homepage), so `github.ts` and `answer.ts` keep one code path.
3. **Changelogs.** Python projects keep history in reStructuredText: `CHANGES.rst` with `Version 3.0.0` or `2.0.0 (2023-04-26)` headings underlined by `-` or `=`. A PyPI-only changelog list and heading matcher handle these; the npm path is not touched, so npm answers and cache keys stay byte-identical and the processing version is not bumped.

The question names the ecosystem ("PyPI package werkzeug"); no marker keeps today's npm path. The bot change that sends that question to 7314 is User Story 4 and ships as its own PR.

## Technical Context

**Language/Version**: TypeScript 5, Node.js 20+ (unchanged)

**Primary Dependencies**: unchanged (`zod`, `semver`, `viem`, `@upstash/redis`). PEP 440 mapping is written in the miner ([R1](research.md)); `@renovatebot/pep440`, which the bot already uses, is the fallback if the mapping proves too narrow, and adding it needs approval.

**Storage**: unchanged. PyPI cache keys include the ecosystem; npm keys are unchanged ([R6](research.md)).

**Testing**: vitest with recorded fixtures for PyPI JSON, GitHub releases, `.rst` changelogs and OSV PyPI responses. Benchmark: 10 PyPI upgrades added to `bench/` (SC-001).

**Target Platform**: Vercel, unchanged. `pypi.org` added to the `safeFetch` allowlist.

**Performance Goals**: every benchmark answer within the 30 s `maxDuration`, at least 9 of 10 within 20 s (SC-004). PyPI JSON for large projects (django, numpy) is a few MB; the allowlist caps it like the npm registry.

**Constraints**: npm code path untouched (FR-010); no new dependency without approval; no paid call in tests; no processing version bump.

**Scale/Scope**: about 12 source files in `miner/src` (US1–US3, US5); in `bot/src` the PyPI question (US4) and new Python lockfile and declaration readers (US6).

## Constitution Check

`miner/.specify/memory/constitution.md` is the unfilled template; the rules in `AGENTS.md` apply instead.

| Rule | Status |
| --- | --- |
| KISS, no abstraction before the third use | Pass: no ecosystem plugin layer. PyPI-only branches sit where behaviour differs (parse, cache, resolve, changelog discovery, heading matching, coverage, OSV, affected, render); everything else is shared. Two ecosystems do not justify an interface; the npm fixture regression test (T005) guards every branch. |
| No new dependency without approval | Pass: PEP 440 mapping in-house; `@renovatebot/pep440` only with approval. |
| Ask before changes touching more than 3 files or 2 modules | **Needs approval**: about 12 miner files; the bot change (US4 and US6: new Python readers, scan.ts rewiring, a TOML parser dependency) is a second module and a separate PR. |
| Never make a paid Telegraph request without approval | Pass: tests use fixtures; the two live purchases through Telegraph (T036) are marked ⚠. |
| Docs in sync | Pass: miner USAGE and README (T030, T043) and the root README "Works with" and Limitations (T035, T051) are updated in the same PRs. |

## Project Structure

### Documentation (this feature)

```text
miner/specs/002-pypi-release-answers/
├── spec.md
├── plan.md            # this file
├── research.md        # R1–R14
├── data-model.md
├── quickstart.md
├── contracts/
│   └── question-and-answer.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code

```text
miner/src/
├── parse.ts            # ecosystem marker; PyPI name rule; Python tool-form adapters (US5)
├── pep440.ts           # NEW: PEP 440 → semver mapping, canonical names; constraints and candidates (US5)
├── pypi.ts             # NEW: fetch + reduce PyPI JSON to the packument shape
├── resolve.ts          # branch on ecosystem; yanked skipped for default "from"; constraints → candidate (US5)
├── types.ts            # NormalizedRequest.ecosystem: "npm" | "PyPI"
├── cache.ts            # repeatKey includes ecosystem for PyPI only
├── safeFetch.ts        # allow GET pypi.org/pypi/<name>/json
├── answer.ts           # pass ecosystem to resolve and OSV; display versions
├── affected.ts         # PyPI: explicit version lists + mapped ranges
├── sources/github.ts   # PyPI-only changelog list; repo from project links; GitHub failure vs missing
├── sources/match.ts    # PyPI-only heading matcher ("Version X", RST underlines); PEP 440 tags
└── sources/osv.ts      # ecosystem parameter

miner/test/             # fixtures/pypi/*, new unit tests
miner/bench/            # PyPI benchmark cases

bot/src/                # US4 and US6, separate PR
├── miner-assessment.ts # PyPI question; answer schema accepts PyPI; PEP 503/440 matching and change filter
├── purchase.ts         # drop the npm-only guard for 7314
├── python-locks.ts     # NEW (US6): uv.lock, poetry.lock, pdm.lock, pylock.toml, Pipfile.lock
├── python-declarations.ts # NEW (US6): pyproject.toml, hatch.toml, Pipfile, requirements, setup.cfg, literal setup.py
└── scan.ts             # wire the readers in; version state and scope
```

**Structure Decision**: single project, existing layout. Two new files (`pep440.ts`, `pypi.ts`) because both are self-contained and testable alone; everything else is an edit in place.

## Phases

1. **Fixtures and contract capture**: record PyPI JSON for the benchmark packages, their `.rst` changelogs and GitHub releases, and OSV PyPI responses. No paid calls.
2. **Versions and names** (`pep440.ts`): mapping, ordering, canonical names. Blocks everything else.
3. **Question** (`parse.ts`, `types.ts`, `cache.ts`): ecosystem marker, request type, cache keys. npm fixtures must stay byte-identical.
4. **Resolution** (`pypi.ts`, `resolve.ts`, `safeFetch.ts`): PyPI record, version resolution, default "from", outage handling.
5. **Sources** (`github.ts`, `match.ts`): repository from project links, PyPI-only changelog discovery and headings, PEP 440 tags (`v2.0.0`, `2.0.0`, `werkzeug-3.0.0`), GitHub failure kept apart from missing sources (R9).
6. **Security** (`osv.ts`, `affected.ts`): PyPI ecosystem, explicit version lists and mapped ranges, `unknown` when a range is unmappable (R8).
7. **Wiring and output** (`answer.ts`, `render.ts`): end-to-end fixture tests; npm fixtures byte-identical.
8. **Python tool forms in the miner** (US5, added 1 Dec 2026; `pep440.ts`, `parse.ts`, `resolve.ts`): uv, Poetry, pip, Pipenv, PDM and Hatch markers; PEP 440 specifier sets and Poetry constraints resolved to the highest satisfying release (R11); requirement lines, `pyproject.toml` lines and lockfile entries read from the question (R12); conda and non-PyPI sources out of scope. Done before the deploy, so the first deployed version already understands these forms.
9. **Benchmark**: 10 PyPI upgrades with per-case times, plus the npm set unchanged (SC-001 to SC-004), plus the same upgrade in every tool form (SC-006).
10. **Deploy** ⚠: Vercel deploy; no environment change. One live unpaid request through the miner's own endpoint.
11. **Bot: supported Python layouts** (US6, separate bot PR): inventory of uv, Poetry, PDM, Hatch, Pipenv, PEP 621, `pylock.toml`, requirements and setuptools layouts (R13), with version state (`locked`, `pinned`, `assumed`) and scope (`runtime`, `optional`, `development`, `build`, `environment`, `unknown`), without running any repository or dependency code. Report-only for lockfile projects; lockfile regeneration is cut (R14). Needs approval: a TOML parser dependency.
12. **Bot: ask 7314** (US4, same bot PR) ⚠: PyPI question to 7314, routing and name-matching tests; then two paid purchases (urllib3, werkzeug) with approval.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Own PEP 440 mapping instead of a library | No new dependency; real-world versions are mostly semver-shaped | A full PEP 440 library is the fallback, but needs approval and is more than the benchmark needs |
| PyPI record reduced to the packument shape | Keeps one code path in `github.ts` and `answer.ts` | A separate PyPI pipeline would duplicate source retrieval and extraction |
