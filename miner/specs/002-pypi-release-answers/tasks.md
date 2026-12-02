# Tasks: PyPI release answers

**Input**: Design documents from `miner/specs/002-pypi-release-answers/`
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/question-and-answer.md](contracts/question-and-answer.md)

**Tests**: included. The miner is fixture-tested (no network, no purchases), and FR-010 needs a byte-for-byte regression check on the npm fixture answers.

**⚠** marks a task that needs explicit approval first: a paid Telegraph call, a deploy, or a new dependency. "Needs approval" in these docs is not approval.

Paths are relative to `miner/` unless they start with `bot/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US4 from spec.md

---

## Phase 1: Setup (fixtures)

**Purpose**: record the upstream data every later test reads. Unpaid public reads only.

- [x] T001 Pick the 10 benchmark upgrades (urllib3 1.26.20 → 2.5.0, werkzeug 2.3.8 → 3.0.6, flask 2.3.3 → 3.0.3, sqlalchemy 1.4.54 → 2.0.36, pydantic 1.10.19 → 2.10.0, django 4.2.17 → 5.0.10, requests 2.31.0 → 2.32.3, pytest 7.4.4 → 8.3.4, Flask-SQLAlchemy 2.5.1 → 3.1.1, sshuttle 1.3.2 → 2.0.0) and confirm each version is published on pypi.org today; write the list with the check date in test/fixtures/pypi/README.md
  - Done 1 Dec 2026: all 20 versions published. sshuttle has no project links, so it is the expected `not_found` case.
- [x] T002 [P] Record `https://pypi.org/pypi/<name>/json` for the 10 packages plus one 404 into test/fixtures/pypi/<name>.json
  - Trimmed to the fields the miner reads, one summary file entry per release (earliest upload, all-yanked). Real data has no-file releases, all-yanked releases and SQLAlchemy `2.0.5.post1` inside its range.
- [x] T003 [P] Record GitHub releases and the changelog files (`CHANGES.rst` for werkzeug, flask, urllib3; others as found) into test/fixtures/github/<owner>__<repo>/
  - Narrowed: werkzeug and urllib3 only (the e2e tests), stored as test/fixtures/github/<repo>.* like the existing zod files; flask and the rest are read live by the benchmark (T031).
- [x] T004 [P] Record OSV `/v1/query` responses for the PyPI ecosystem for urllib3 and werkzeug (both versions), and find one advisory that has only an explicit `versions` list; save into test/fixtures/osv/pypi-<name>-<version>.json
  - Saved as `pypi-<name>@<version>.json`. No real list-only advisory exists among them (all have list and range), so `pypi-list-only.json` is derived from GHSA-29vq-49wr-vm6x with `ranges` removed, labelled in the README.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: npm baseline, versions, names, request type, cache keys.

- [x] T005 Save the current npm fixture answers as a baseline and add a test that compares them byte for byte, in test/unit/npm-regression.test.ts; run the live npm benchmark once and keep outcome and item count per case in bench/npm-baseline.json (FR-010, SC-003)
  - Fixture half done: 7 npm cases (zod with and without model, got, no notes, monorepo, missing version, not a package) plus every cache key written, snapshotted in test/unit/__snapshots__/npm-baseline.json before any `src` change, fixed clock; wall-clock stamps (`retrievedAt`, OSV "checked at") are blanked because retrieval does not use `deps.now`. **Live half deferred to T031**: the benchmark calls the deployed miner, which buys model extraction, so it is a paid run needing approval.
- [x] T006 [P] Write PEP 440 tests in test/unit/pep440.test.ts. Supported: `3` → `3.0.0`, `3.1` → `3.1.0`, `v3.1` → `3.1.0`, `01.02` → `1.2.0`, `2.0.0rc1` → `2.0.0-rc.1`, `2.0.0c1` → `2.0.0-rc.1`, `1.0pre2`/`1.0preview2` → `1.0.0-rc.2`, `1.0b2`, `1.0-beta.2`, `1.0.0_alpha3`, `1.0a` → `1.0.0-alpha.0`. Unsupported (`null`): epochs `1!2.0`; post `1.0.post1`, `1.0post1`, `1.0.post`, `1.0post2`, `1.0-post2`, `1.0_post2`, `1.0.post-2`, `1.0-1`, `1.0r1`, `1.0-r`, `1.0rev1`; dev `1.0.dev3`, `1.0dev`, `1.0-dev2`, `1.0_dev2`, `1.0.dev`; combined `1.0rc1.post1`, `1.0a1.dev1`; local `1.0+local`; four parts `1.2.3.4`. Bounds: `9007199254740991.0` maps, `9007199254740992.0` is `null`; a mapped string over 256 characters is `null`. Release-segment placement for unmappable versions (research R1): `1!2.0` above any range; `1.5.post1` inside 1.0 → 2.0; `1.0.post1` with `from` 1.0 and `2.0.dev1` with `to` 2.0 "may be in range"; `0.9.post1` and `2.1.dev1` outside. Names: `Flask_SQLAlchemy`, `flask.sqlalchemy` → `flask-sqlalchemy`
  - 49 tests; the length bound applies to the input (a mapped string cannot exceed it once leading zeros are dropped). Also covers `isPypiName` and SQLAlchemy's real `2.0.5.post1` placement.
- [x] T007 Implement `toSemver(version)`, `comparePep440(a, b)`, `normalizePep440(version)` (for exact matching) and `canonicalName(name)` in src/pep440.ts (research R1, R3); T006 passes
  - Changed: no `normalizePep440`; exact list matching is `toSemver` equality (research R8 updated). Added `placeUnordered` (R1 placement) and `isPypiName` (R6).
- [x] T008 [P] Widen `NormalizedRequest.ecosystem` to `"npm" | "PyPI"` in src/types.ts and update test/unit/types.test.ts
- [x] T009 [P] Add `ecosystem` to the `repeatKey` identity only for PyPI in src/cache.ts (research R6); tests in test/unit/cache.test.ts: npm keys equal today's, npm and PyPI with the same name and versions differ

**Checkpoint**: `pnpm --filter ./miner test` passes, T005 included. No processing version bump (research R7).

---

## Phase 3: User Story 2 - The question says which ecosystem (Priority: P1)

**Goal**: PyPI questions are recognised; npm questions parse exactly as before.

**Independent Test**: parse tests for every row of contracts/question-and-answer.md; all existing parse tests unchanged.

- [x] T010 [P] [US2] Add parse tests for the contract's question table (PyPI markers, npm marker, both → `needs_clarification`, no marker → npm) in test/unit/parse.test.ts
  - Also: PEP 440 spellings outside the subset reach the resolver unchanged; a marker inside a name (`pypi-utils`, `npm-check`) is not a marker. Three existing `toEqual` assertions gained `ecosystem: "npm"`.
- [x] T011 [US2] Return `ecosystem` from `parse()`; detect `PyPI`, `pypi.org`, `Python package`, `npm` (not `pip`, a package name); treat markers as filler; for PyPI accept names matching `^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$` (tests: `-flask` and `flask-` rejected) and PEP 440 versions in src/parse.ts
  - npm keeps its exact version, name and filler rules (`NPM_RULES`); PyPI rules are a second set chosen by the marker.
- [x] T012 [US2] Pass the parsed ecosystem through `answer()` to the request and the repeat key in src/answer.ts
  - No `answer.ts` edit needed: the parse result carries `ecosystem` into `repeatKey()` and `resolve()`. Until T021, `resolve()` answers a PyPI question with `unknown_package` instead of looking it up on npm; test/unit/answer.pypi.test.ts checks no npm URL is fetched and npm's cached answer is not served.

**Checkpoint**: T005 still passes.

---

## Phase 4: User Story 1 - Sourced answer for a PyPI upgrade (Priority: P1) 🎯 MVP

**Goal**: `found` answers with verified excerpts for PyPI upgrades.

**Independent Test**: fixture test for werkzeug 2.3.8 → 3.0.6 and urllib3 1.26.20 → 2.5.0 returns `found`, every excerpt is a substring of its cited source, and coverage lists the releases in range.

### Tests

- [x] T013 [P] [US1] Tests for reducing PyPI JSON (versions, earliest upload time; the three file states of research R2: no files → not yanked, in `noFiles`, no time; all files yanked → yanked; one file not yanked → normal; repository from `project_urls` in the research R4 order, non-repository GitHub links rejected, homepage) in test/unit/pypi.test.ts
- [x] T014 [P] [US1] Tests for PyPI resolution in test/unit/resolve.test.ts: exact, `3.1`, pre-release, default "from" skips yanked, unpublished version → `not_found` naming the closest versions, unsupported requested version (`1!2.0`, `1.0.post1`, `1.2.3.4`) → `out_of_scope` naming the rule, 404 → `unknown_package`, 5xx and timeout → `temporarily_unavailable`
- [x] T015 [P] [US1] Tests for the PyPI heading matcher (`Version 3.0.0` over `-----`, `2.0.0 (2023-04-26)` over `=====`, `~` and `^` underlines) and PEP 440 tags (`3.0.0`, `v3.0.0`, `werkzeug-3.0.0`) in test/unit/match.test.ts; plus a test that npm headings parse exactly as before
- [x] T016 [P] [US1] Tests for changelog discovery in test/unit/github.test.ts: each of the 11 FR-006 paths is found when it is the only one; with two candidates the earlier one in the list wins and the other is not read; none present → falls through to releases only; npm requests still use the old `CHANGELOG_NAMES`
- [x] T017 [US1] Tests for source failures in test/unit/github.test.ts (after T016, same file) (research R9): no repository link → `not_found` with reason; GitHub 5xx/rate limit with nothing read → `temporarily_unavailable` with HTTP 200; one source failed, others read → partial coverage
- [x] T018 [P] [US1] End-to-end fixture tests for werkzeug and urllib3 (`found`, excerpts verified) and the research R1 placement rule end to end: `1.5.post1` in 1.0 → 2.0 listed as not covered; `2.0.dev1` with `to` 2.0 listed as "unordered, may be in range"; `0.9.post1` not listed; coverage partial in the first two cases only, in test/unit/answer.pypi.test.ts

### Implementation

- [x] T019 [P] [US1] Allow `GET pypi.org` path `^/pypi/[^/]+/json$` with the npm registry's size cap in src/safeFetch.ts; test in test/unit/safeFetch.test.ts
- [x] T020 [US1] Implement `pypiUrl(name)` and `reducePypiProject(body)` returning the packument shape plus `yanked` in src/pypi.ts (data-model.md)
- [x] T021 [US1] Branch `resolve()` on ecosystem: fetch through `pypiUrl`, order with `comparePep440`, keep PyPI spelling in `fromResolved`/`toResolved`, skip yanked and no-file releases for the default "from", `out_of_scope` for unsupported requested versions, in src/resolve.ts
- [x] T022 [US1] Add `PYPI_CHANGELOG_NAMES` (FR-006 order, first match wins) used only for PyPI requests in src/sources/github.ts; `CHANGELOG_NAMES` unchanged
- [x] T023 [US1] Add a PyPI-only heading matcher (`Version ` prefix, `=`/`-`/`~`/`^` underlines, versions through `toSemver`) and PEP 440 tag matching in src/sources/match.ts; npm matcher unchanged
- [x] T024 [US1] Map versions through `toSemver` where src/coverage.ts and src/sources/github.ts compare versions for PyPI requests; place unmappable releases by the research R1 rule (outside, not covered, or "unordered, may be in range")
- [x] T025 [US1] Keep GitHub failures apart from missing sources on the PyPI path (research R9), reusing `optionalSourceFailed`, in src/sources/github.ts and src/answer.ts
- [x] T026 [US1] Say "PyPI" instead of "npm" in user-facing reasons for PyPI requests in src/resolve.ts and src/render.ts

**Checkpoint**: T013–T018 pass; T005 still passes. MVP: the miner answers PyPI questions locally.

**Phase 4 as built** (331 tests pass, T005 baseline unchanged):
- Versions are mapped once, in `pypi.ts`, so `coverage.ts` and the rest of the pipeline are unchanged (T024 needed no edit there); `pypiSpelling` gives the request PyPI's spelling in the answer. Change and coverage versions use the semver form (contract updated).
- Unorderable releases go in a new optional `coverage.unordered` (PyPI only, omitted when empty), because `render.ts` sorts coverage with `semver.compare` and could not hold `2.0.5.post1` in `notCovered`.
- New resolver result `unsupported_version` → `out_of_scope`; an unknown PyPI project keeps its asked request so the answer says "npm and PyPI" (T026); npm keeps its wording.
- Tests: T013 and T015 in test/unit/pypi.test.ts; T014, T016, T017 and T018 end to end in test/unit/answer.pypi.test.ts (not resolve.test.ts / github.test.ts), with real werkzeug and urllib3 fixtures and the labelled synthetic `PyProj`.
- Review fix: tag templates use PyPI's spelling, and a tag without it gives no template, so tag comparisons never reuse one fixed tag.
- T025 needed no new code: the existing release, changelog and outage handling already separates the three cases once the PyPI record names its repository.

---

## Phase 5: User Story 3 - Security advisories for PyPI upgrades (Priority: P2)

**Goal**: OSV advisories for PyPI with the same conclusions as npm.

**Independent Test**: with the T004 fixtures, an advisory fixed between the two versions is `fixed_by_upgrade`; a list-only advisory is found; an unmappable range gives `unknown`.

- [x] T027 [P] [US3] Tests in test/unit/osv.test.ts and test/unit/affected.test.ts (research R8): list only (an advisory with no range, `from` in the list); ECOSYSTEM ranges only; both present (affected if either says so); unmappable range event → `unknown`
  - Plus end to end in test/unit/answer.pypi.test.ts with werkzeug's real OSV records (GHSA-2g68… fixed by 2.3.8 → 3.0.6, GHSA-29vq… still affected) and the derived list-only record.
- [x] T028 [US3] (after T025, same `answer.ts`) Add an `ecosystem` parameter to `advisoriesFor()`, the query and the `affected` filter in src/sources/osv.ts; pass it from src/answer.ts
  - PyPI queries use the PEP 503 name and PyPI's spelling of both versions; names in records are compared by PEP 503 form. npm reduction is unchanged.
- [x] T029 [US3] For PyPI, check the explicit `versions` list by `toSemver` equality and map range events through `toSemver`; an unmappable event keeps returning `null` (→ `unknown`) in src/affected.ts
  - Done in `reduceOsv` (osv.ts), not affected.ts: list entries and events are mapped when the record is reduced, so affected.ts and correlate.ts needed no change; unmappable list entries are dropped (they cannot equal a supported version), unmappable events are kept as written and read as unknown.

---

## Phase 5b: User Story 5 - Questions from every Python install method (Priority: P1, miner, before the deploy)

**Goal**: uv, Poetry, pip, Pipenv, PDM and Hatch questions, with their ranges, lines and lockfile entries, are understood as PyPI questions.

**Independent Test**: every row of the contract's tool-form table (Werkzeug 2.3.8 → 3.0.6 in 14 forms) gives the same normalised request and change list (SC-006); the R11 candidate table passes (SC-007).

- [x] T037 [P] [US5] Constraint tests in test/unit/pep440.test.ts: every row of research R11 over a recorded release list (`test/fixtures/pypi/werkzeug.json`), including `^0.2.3`, `^0.0.3`, `~2`, `==2.3.*`, `!=`, `===`, comma-joined sets, pre-releases excluded unless named, **a constraint only a pre-release satisfies → that pre-release** (PEP 440), yanked and no-file releases skipped, no satisfying release → none
- [x] T038 [US5] Implement `parseConstraint(text, dialect)` and `highestSatisfying(constraint, packument)` in src/pep440.ts (R11): PEP 440 specifier sets and Poetry constraints as intervals over the mapped versions
- [x] T039 [P] [US5] Parse tests in test/unit/parse.test.ts for every row of the contract's tool-form table (14 rows: plain, uv, Poetry, PEP 621, pip, Pipenv, PDM, Hatch, `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `pylock.toml`, requirement line), each giving the same package and resolved from and to (where the row states them exactly), plus: tool names as the package (`uv`, `pip`, `poetry`, `hatch`, `pdm`), an unlisted form rejected with its reason, npm and a Python file in one question → `needs_clarification`, conda → `out_of_scope`, `git+https://…` and `--index-url` → `out_of_scope`; all existing npm parse tests unchanged
- [x] T040 [US5] Extend src/parse.ts (R12) with input adapters that all return one normalised request: the command, tool-name and file markers; PEP 508 requirement lines (extras and markers stripped), Poetry `name = "…"` and inline tables, `poetry add name@…`, Pipfile entries, Hatch `dependencies` / `extra-dependencies` items, lockfile entries (`uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml`, `Pipfile.lock`); specifiers kept as `fromRequested` / `toRequested`; conda and non-PyPI sources answered `out_of_scope` with the reason
- [x] T041 [US5] Resolve specifiers in src/resolve.ts `resolvePypi`: an exact or lockfile version as today, otherwise `highestSatisfying`; none → `not_found` naming the closest releases; the answer's line reads "Requested <constraint>; highest PyPI candidate satisfying it: <version>", never "what the tool installs"
- [x] T042 [US5] End-to-end in test/unit/answer.pypi.test.ts: all 14 tool forms of the contract give the same `request.fromResolved` / `toResolved` and the same change list as the plain question (SC-006); T005 npm baseline unchanged
- [x] T043 [P] [US5] Add the tool forms to miner/README.md "PyPI questions" and to quickstart smoke checks; state that conda and private indexes are out of scope

**Phase 5b as built** (all tests pass, T005 npm baseline unchanged):
- `parseConstraint` / `highestSatisfying` in src/pep440.ts: PEP 440 specifier sets and Poetry constraints as clauses over the mapped versions; `<V` excludes V's pre-releases; the PEP 440 pre-release fallback is applied.
- src/parse.ts: command, file and tool-name markers, conda and non-PyPI sources answered `out_of_scope`, and adapters for lockfile entries, `Pipfile.lock`, `name@constraint`, `pyproject.toml` / `Pipfile` lines and PEP 508 requirements (environment markers stripped). Questions with none of these still go through the word-based parser unchanged.
- src/resolve.ts: an exact version (also `==` / `===`) must be published as written; a constraint becomes the highest PyPI candidate; render says so ("not what a package manager would install"), and the "from version assumed … before the line" sentence stays for defaults only.
- 14-form end-to-end test passes against the recorded Werkzeug data (SC-006).
- Known limitation: a tool name in an npm question's prose, not followed by a version ("does uv support zod 3 to 4?"), makes it a PyPI question; the bots never phrase questions that way.

---

## Phase 6: Docs, benchmark and deploy (miner PR)

- [x] T030 [P] Document PyPI questions in USAGE.md and README.md: the marker, the supported version subset, what is not covered (non-GitHub projects, epochs, post and dev releases, four-part versions)
  - README has a "PyPI questions (built, not deployed)" section stating it is fixture-tested only; USAGE, which describes production, still says npm only and links there. Both get updated to "live" at T032.
- [ ] T031 Add the 10 PyPI cases, with expected breaking changes whose quotes are checked word for word against their sources, to bench/transitions.json; run `pnpm --filter ./miner bench`; record in bench/report.md, per case and in total: found or not, true and false positives, recall and precision of breaking changes against the SC-001 thresholds (80% recall, 90% precision, set before the run), excerpt verification failures (SC-002, must be 0) and times (SC-004); compare the npm cases' outcome and item count with bench/npm-baseline.json on the same day (SC-003)
  - Revised 1 Dec 2026 (SC-001 split), in order:
    - [x] T031a Draft the gold set for urllib3, Werkzeug and Flask plus the sshuttle negative control in bench/pypi-gold-draft.json. Done: 45 + 4 + 3 candidate breaking changes and 12 deprecations, every quote one line copied from the changelog and checked as a substring; 27 entries marked JUDGE for the reviewer.
    - [ ] T031b **Gate: a team member reviews the draft** (keep, drop or reclassify every JUDGE entry, add misses, set `reviewedBy`), then moves it into bench/transitions.json.
    - [x] T031c ⚠ After T032: run the three scored cases and sshuttle against production with the model. Separate hard cap **0.06 test USDC** for the three answers, approved explicitly before the run.
      - Spend approved 1 Dec 2026. Run locally instead (deploy not approved): bench/pypi-live-2026-12-01.md. 0.04 spent; the local `.env` used LLM miner 302, whose four replies were all invalid but charged, so the answers are rule-based only. Outcomes 4/4 as expected, firm draft recall 23/25. Still open: a run with the production model (7413), which needs the deploy or 7413's endpoint locally.
      - Done 1 Dec 2026 against production with 7413: outcomes 4/4, firm draft recall 23/25, all-entries 26/52 (bench/pypi-prod-2026-12-01.md). Provisional until T031b. Finding: the model budget marks most releases of long ranges "not covered (budget)".
    - [ ] T031d Report TP, FP, FN, recall, precision and quote failures in bench/report.md against 80% / 90% / 0.
    - [ ] T031e Run the six source-coverage probes; record per case whether the release material was found and read, and name docs-only changelogs as unsupported sources.
- [x] T032 ⚠ Re-check on the node that 7314's registration still lists `success_values: [found, not_found, needs_clarification, out_of_scope]` (research R10); deploy to Vercel (no environment change); run the quickstart smoke checks against production with the miner key (unpaid, direct to the miner, not through Telegraph)
  - Done 1 Dec 2026: registration unchanged (docs/telegraph/miner-7314-registration-2026-12-01.md); deployed; 9/9 smoke checks as expected (bench/pypi-prod-2026-12-01.md).

---

## Phase 7a: User Story 6 - Python packages in supported repository layouts are checked (Priority: P1, bot PR)

**Goal**: in every supported layout (R13) the bot inventories Python dependencies with version state and scope, never running repository or dependency code. Inventory only: no lockfile regeneration.

**Independent Test**: one fixture repository per layout gives the expected dependencies, version states and scopes; not-checked sources are listed with reasons (SC-008).

- [ ] T044 [P] [US6] Fixture repositories in bot/test/fixtures/python/: uv (`uv.lock` + `pyproject.toml` with `[dependency-groups]` and extras), Poetry 1 (`[tool.poetry.dependencies]` + groups + `poetry.lock`), Poetry 2 (`[project]` + `poetry.lock`), PDM (`pdm.lock`), PDM with `pylock.toml`, Hatch (`[tool.hatch.envs.*]` `dependencies` / `extra-dependencies`, and a `hatch.toml` variant, with and without `pylock.toml`), Pipenv (`Pipfile` + `Pipfile.lock`), PEP 621 without a lock, `[build-system].requires`, `dynamic = ["dependencies"]`, requirements with ranges, extras, markers, a `-r` include, a `-c` constraints file and a `--hash` pin, `setup.cfg` and literal `setup.py` with `extras_require`, computed `setup.py`, a monorepo with two projects, and git / URL / path / private-index dependencies
- [ ] T045 ⚠ [US6] Choose and approve a TOML parser for the bot (new dependency; reason in the PR): needed for `uv.lock`, `poetry.lock`, `pdm.lock` and `pyproject.toml`
- [ ] T046 [US6] Tests in bot/test/scan-python.test.ts: for each fixture, the dependencies with version state (`locked`, `pinned`, `assumed` + candidate) and scope (`runtime`, `optional`, `development`, `build`, `environment`, `unknown`); transitive lockfile entries excluded; nothing taken from the `-c` file as a dependency; markers kept as conditions; not-checked entries with reasons (including `dynamic`); a test that no process is spawned during the scan
- [ ] T047 [US6] Implement lockfile readers (`uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml`, `Pipfile.lock`) in bot/src/python-locks.ts
- [ ] T048 [US6] Implement declaration readers with scope (`pyproject.toml` PEP 621 and extras, `[dependency-groups]`, `[build-system]`, `[tool.poetry]`, `[tool.uv]`, `[tool.pdm]`, `[tool.hatch.envs.*]`; `hatch.toml`; `Pipfile`; requirements with `-r` includes and separate `-c` constraints; `setup.cfg` and literal `setup.py` with `extras_require`) in bot/src/python-declarations.ts
- [ ] T049 [US6] Wire them into bot/src/scan.ts: one project per directory; version state and scope on every entry; buy for direct `runtime` and `development` dependencies in state `locked` or `pinned` (as today); `assumed` dependencies get no purchase and no PR and go in a separate "not pinned" run-summary section with any candidate advisory; replace today's "Python manifest is not resolved here" skips; requirements `==` behaviour unchanged for existing installs
- [ ] T050 [US6] Report-only for lockfile projects (research R14): name the declaration change and the local command to regenerate the lockfile; open no PR for them. PRs stay limited to `requirements*.txt` exact pins.
- [ ] T051 [P] [US6] Root README "Works with" lists the supported Python layouts, the version states and scopes, and what is not checked (conda, private indexes, git / URL / path, dynamic or computed dependencies, lockfile regeneration)

---

## Phase 7: User Story 4 - The PR Agent buys Python answers from 7314 (Priority: P2, separate bot PR)

**Goal**: Python dependencies get 7314's answers.

**Independent Test**: bot unit tests for the question, the routing to 7314 and the answer match.

- [x] T033 [P] [US4] Tests in bot/test/action-miner-assessment.test.ts and bot/test/action-purchase.test.ts: the PyPI question text; the purchase for a Python dependency goes to miner `7314` and the accepted answer is the one from that purchase; no npm-only refusal; pin `Flask_SQLAlchemy==3.0.0` matches an answer naming `Flask-SQLAlchemy` 3.0; change versions are filtered from exclusive, to inclusive, without throwing: a change at `from` dropped, at `to` kept, `3.0` and `3.0.0` equal, an intermediate `2.0.0rc1` ordered between `1.9` and `2.0`; a pin or target outside the FR-003 subset (`1.0.post1`) is not bought
- [x] T034 [US4] Add "the PyPI package" to `migrationPrompt` for PyPI, accept `ecosystem: "npm" | "PyPI"` in `migrationAnswer`, compare PyPI names by PEP 503 form and versions by PEP 440 equality, and filter PyPI change versions with `@renovatebot/pep440` instead of `semver` (from exclusive, to inclusive) in bot/src/miner-assessment.ts; skip the purchase, with the reason in the run summary, when the pin or target is outside the FR-003 subset; remove the 7314 npm-only refusal and send `migrationPrompt` for PyPI in bot/src/purchase.ts
  - Note (#88): versions are matched and filtered through the miner's own `toSemver` (miner/src/pep440.ts), not `@renovatebot/pep440`; inside the FR-003 subset that is the same order and equality, and it keeps the bot and the miner on one mapping.
- [ ] T035 [P] [US4] Update the "Works with" note and Limitations for Python in README.md (root)
- [x] T036 ⚠ Only after T031 meets SC-001 and the unpaid T032 smoke checks give useful, correctly scoped urllib3 and werkzeug answers: two paid purchases through Telegraph, about 0.04 test USDC in total: urllib3 and werkzeug as pinned in `borodedamie/content-place-api`; record both receipts in the README evidence index (SC-005)
  - Done 1 Dec 2026 on the user's instruction, before T031b and with partial coverage known: both `found`, 0.02 USDC each, escrow epoch 94; receipts in the root README under the evidence index.

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → Phases 3 and 4. US2 (Phase 3) comes before US1 (Phase 4) because the request type and the parsed ecosystem are needed to reach the PyPI resolver.
- US3 (Phase 5) needs Phase 4's resolver. T027 and T029 can run in parallel with T022–T026; T028 waits for T025 (both edit `answer.ts`).
- US5 (Phase 5b) needs Phases 2–4 and comes before the deploy (T032), so the first deployed miner understands every Python tool's form.
- Phase 6 needs Phases 3–5b. T032 needs approval.
- US6 (Phase 7a) and US4 (Phase 7) are one bot PR, after T032. US6 can start any time (it does not need the miner); T045 needs a decision; T036 needs the whole bot PR.

## Parallel Opportunities

- T002, T003, T004 (different fixture folders).
- T006 alongside T008 and T009.
- T013–T016, T018, T019 (different test files and `safeFetch.ts`); T017 follows T016.
- T027 alongside T022–T026.
- T030 alongside T031; T033 and T035 together.

## Implementation Strategy

1. **MVP**: Phases 1–4. The miner answers PyPI questions from fixtures; npm byte-identical.
2. Add US3 (security), then US5 (Python tool forms, Phase 5b), then docs and benchmark; deploy with approval. Do not deploy before Phase 5b.
3. Bot PR: US6 (layout inventory, Phase 7a) and US4 (ask 7314, Phase 7); then two approved paid purchases to prove SC-005.

## Approval Summary

| Task | Why |
| --- | --- |
| Whole miner PR | touches about 12 files (AGENTS.md: ask before more than 3 files); approved 1 Dec 2026 ("implement") |
| Bot PR (US4 + US6) | a second module: new Python readers, scan.ts rewiring, purchase and assessment changes |
| T032 | production deploy |
| T036 | two paid Telegraph requests, about 0.04 test USDC (approved 1 Dec 2026, when ready) |
| T045 | new bot dependency: a TOML parser |
| Fallback: `@renovatebot/pep440` in the miner | new dependency, only if the R1 subset proves too narrow |

## Out of scope

- Conda packages (`environment.yml`, conda-forge): a different package source, not PyPI.
- Private indexes and git, URL or path dependencies: listed as not checked.
- Regenerating Python lockfiles and update PRs for lockfile projects (research R14): needs its own feature with an execution-security model.
- The bot guard against bad fallback miners (separate change, discussed on PR #86).
