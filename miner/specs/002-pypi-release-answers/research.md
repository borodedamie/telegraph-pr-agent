# Research: PyPI release answers

Date: 2026-12-01. Values below come from the miner code on `upstream/main` (c1110e7) and from the public formats named. Re-check PyPI and OSV responses when recording fixtures (T002–T004).

## R1. Version ordering: PEP 440 mapped onto semver

- **Decision**: `pep440.ts` maps a PEP 440 version to a semver string for ordering and keeps the original for display. Supported subset, and nothing else:
  - release: one to three parts, optional `v`, leading zeros dropped (`01.2` → `1.2.0`); `N` → `N.0.0`, `N.M` → `N.M.0`;
  - pre-release: `a`/`alpha` → `-alpha.K`, `b`/`beta` → `-beta.K`, `rc`/`c`/`pre`/`preview` → `-rc.K`; separators `.`, `-`, `_` or none; missing `K` is `0`.
  - Bounds: each numeric part at most `Number.MAX_SAFE_INTEGER` and the input at most 256 characters (`MAX_SAFE_INTEGER` and `MAX_LENGTH` in `semver/internal/constants.js`). Anything larger maps to `null`. Leading zeros are dropped, so the mapped string is always shorter than the limit.
  - Unsupported, mapped to `null`: epochs (`1!2.0`); post releases in every spelling (`.postN`, `postN`, `-postN`, `_postN`, `.post-N`, `.post` with implicit `0`, `-N`, `rN`, `-r`, `revN`); dev releases in every spelling (`.devN`, `devN`, `-devN`, `_devN`, `.dev` with implicit `0`); any combination with a supported suffix (`1.0rc1.post1`, `1.0a1.dev1`); local versions (`+x`); four or more release parts (`1.2.3.4`). Rejecting a feature is fine; reading it as a stable release is not.
  - A requested version that maps to `null` gives `out_of_scope` with the reason ("1!2.0 uses an epoch, which this miner does not order"); `not_found` and `needs_clarification` would misstate what happened.
  - **Published versions that map to `null`**: the miner cannot order them, so it does not claim they are inside the range. It places each one by what it can establish. An epoch of 1 or more sorts after every epoch-0 version, so it is above `to` and outside. Otherwise it compares the release segment only (the numbers before any suffix, zero-padded). A segment strictly below `from`'s or strictly above `to`'s is outside and ignored. A segment strictly between them is inside and listed as not covered. A segment equal to `from`'s or `to`'s (`1.0.post1` with `from` 1.0, `2.0.dev1` with `to` 2.0) cannot be ruled in or out, so it is listed as "unordered, may be in range". Either listing makes coverage partial.
- **Rationale**: the whole miner (`coverage.ts`, `affected.ts`, `github.ts`, `match.ts`, `render.ts`, `extract/model.ts`) orders with `semver`. A mapping at the boundary leaves all of it unchanged. Upgrades the bot asks about are between stable releases, which almost always fit.
- **Alternatives**: `@renovatebot/pep440` (already a bot dependency, Apache-2.0): complete, but every `semver.*` call would need an ecosystem switch. Kept as fallback, needs approval.

## R2. PyPI project data

- **Decision**: `GET https://pypi.org/pypi/<name>/json`. Reduce to `{ name: info.name, versions, time, "dist-tags": { latest: info.version }, repository, homepage, yanked }`. `time[v]` is the earliest `upload_time_iso_8601` among the release's files. Three file states, kept apart:
  - **no files**: no time, not yanked, and not installable, so never picked as a default "from"; still valid when named;
  - **all files yanked** (at least one file, every one yanked): listed in `yanked`;
  - **at least one file not yanked**: normal.
  `yanked` must not be computed as `files.every(f => f.yanked)`, which is `true` for an empty list.
  404 → the resolver's internal `unknown_package`, which `outcome.ts` turns into the answer outcome `out_of_scope`, as for npm. `unknown_package` is not an answer outcome; the outcome enum is `found`, `not_found`, `needs_clarification`, `out_of_scope`, `temporarily_unavailable`. 5xx or timeout → `temporarily_unavailable`.
- **Rationale**: same shape as the npm packument, so `github.ts` (which reads `packument.time[from]`, `name`, `homepage`) works unchanged.
- **Alternatives**: the Simple API (PEP 691) has no project links; libraries.io needs a key.

## R3. Canonical names

- **Decision**: PEP 503 normalisation (`lowercase`, runs of `-`, `_`, `.` → `-`) for the request URL and cache keys; the answer names `info.name` as PyPI spells it.
- **Rationale**: `Flask-SQLAlchemy` and `flask_sqlalchemy` are one project; cache entries must not split.

## R4. Source repository

- **Decision**: look through `info.project_urls` in this order: keys matching `source`, `repository`, `code`, `github`, then `changelog`/`changes`/`release notes`, then `homepage`, then `info.home_page`. Take the first URL whose host is `github.com` and whose path has an owner and a repository. Convert it to the packument `repository` form `{ type: "git", url }`.
- **Rationale**: the npm path already derives the repository with `repoIdentity()`; reusing it keeps one GitHub code path.
- **Alternatives**: following docs links to find GitHub: unbounded, skipped.

## R5. Changelogs

- **Decision**: a separate `PYPI_CHANGELOG_NAMES` list, used only for PyPI requests, in this order (first match wins, files never combined): `CHANGES.rst`, `CHANGELOG.rst`, `HISTORY.rst`, `NEWS.rst`, `CHANGES.md`, `CHANGELOG.md`, `HISTORY.md`, `CHANGES.txt`, `docs/changes.rst`, `docs/changelog.rst`, `docs/history.rst`. A PyPI-only heading matcher in `match.ts` accepts a leading `Version ` and RST underlines of `=`, `-`, `~` or `^`; versions in headings go through R1. npm keeps `CHANGELOG_NAMES` and today's matcher untouched.
- **Rationale**: `werkzeug` and `flask` use `CHANGES.rst` with `Version 3.0.0` / `-------------`; `urllib3` uses `CHANGES.rst` with `2.0.0 (2023-04-26)` / `==================`. Keeping the changes PyPI-only means npm answers cannot change (FR-010).
- **Alternative rejected**: one shared list for both ecosystems: would change npm answers for packages with only an `.rst` changelog and force a processing version bump and a full cache rebuild.

## R6. Ecosystem in the question and in cache keys

- **Decision**: markers `PyPI`, `pypi.org`, `Python package` (case-insensitive) set PyPI; `pip` is not a marker because it is also a package name; `npm` sets npm; both → `needs_clarification`. The markers are filler words for name finding. PyPI names must match `^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$` (PEP 508: starts and ends with a letter or digit, no scopes), then are normalised per R3. `repeatKey` today hashes only package and versions (`cache.ts:215`): it adds `ecosystem` to the identity only when the ecosystem is PyPI, so every npm key stays the same. `answerKey` hashes the whole `NormalizedRequest`, which already carries `ecosystem: "npm"`, so npm keys are unchanged there too.
- **Rationale**: without the ecosystem in `repeatKey`, "requests 2.31.0 → 2.32.0" on npm and PyPI would share an answer.

## R7. Processing version

- **Decision**: no bump; stays `p10`.
- **Rationale**: npm processing is unchanged (R5, R6), and PyPI answers have no old cache entries to invalidate. A bump would rebuild every npm answer for nothing and need a production setting change.

## R8. OSV

- **Decision**: query `{ package: { ecosystem: "PyPI", name: canonical }, version }`; filter `affected` entries by ecosystem `PyPI`. For each entry:
  1. **Explicit list** (`affected[].versions`): a version is affected when a list entry maps to the same semver string (`toSemver(entry) === toSemver(version)`, so `3.0` matches `3.0.0`). This is an exact match, independent of ordering; an entry outside the subset maps to `null` and can never equal a supported version. Only `from` and `to` are checked, and both are inside the R1 subset (an unsupported requested version ends in `out_of_scope` first).
  2. **Ranges** (`ECOSYSTEM`): events mapped with R1; an unmappable event keeps today's `null` → `unknown`.
  3. **Both present**: affected if either says so; `unknown` only if the list does not contain the version and a range could not be evaluated.
- **Rationale**: OSV allows an advisory to give only the list, only ranges, or both; reading only ranges would miss list-only advisories. `affected.ts` already returns `null` for non-semver events.

## R9. GitHub failures versus missing sources

- **Decision**: three cases, kept apart. No repository link or no release material in the repository → `not_found` with the reason. A GitHub timeout, 5xx or rate limit with nothing else read → `temporarily_unavailable` (not billed, 001 R11). Some sources read and one failed → today's `optionalSourceFailed`, partial coverage.
- **Rationale**: a failed request is not evidence that release notes do not exist. The miner already tracks `optionalSourceFailed` (`answer.ts`); the PyPI path must reach it the same way.

## R10. Which outcomes are billed

- **Registered configuration** (`miner/specs/001-package-release-miner/contracts/telegraph-miner.yaml`, line 29): `status_path: outcome`, `success_values: [found, not_found, needs_clarification, out_of_scope]`. Telegraph's docs (checked in `docs/telegraph/miner-docs-check-2026-11-04.md`) say a value not listed is a failure and is not charged.

  | Outcome | Billed |
  | --- | --- |
  | `found`, `not_found`, `needs_clarification` | yes |
  | `out_of_scope` (unknown package, unsupported version) | **yes** |
  | `temporarily_unavailable` | no |

- **Consequence**: an unsupported version is a paid "no". The bot must not ask 7314 when the pinned or target version is outside the R1 subset (FR-012, T034); it skips the purchase and says why.
- **Before deploy (T032)**: re-check that the registration on the node still matches this file; the YAML in the repo is what was registered, but the node is authoritative.
- **Decision**: add a fixture test that the PyPI outage path returns `temporarily_unavailable` with status 200.
- **Note**: the "model unavailable" replies from 7310082 were billed because that miner's own registration evidently does not declare a failure status; it is not evidence about 7314. A live check needs a real outage and is not planned.

## R11. Version constraints from Python tools (US5, FR-014)

- **Decision**: a constraint becomes a set of intervals over the mapped versions (R1); the answer resolves to the highest published release in it that has files and is not yanked, with pre-releases only when the constraint names one.

  | Form | Tool | Meaning |
  | --- | --- | --- |
  | `==2.3.8` | PEP 440 | exactly 2.3.8 (`2.3` equals `2.3.0`) |
  | `==2.3.*` | PEP 440 | `>=2.3.0, <2.4.0` |
  | `!=2.3.1` | PEP 440 | excludes 2.3.1 |
  | `>=`, `>`, `<=`, `<` | PEP 440 | as written; `<3` excludes 3.0 pre-releases unless named |
  | `~=2.3` | PEP 440 | `>=2.3, ==2.*` → `<3.0` |
  | `~=2.3.1` | PEP 440 | `>=2.3.1, <2.4.0` |
  | `===2.3.8` | PEP 440 | exact string match, no normalisation |
  | `^2.3.1` | Poetry | `>=2.3.1, <3.0.0` |
  | `^0.2.3` | Poetry | `>=0.2.3, <0.3.0` |
  | `^0.0.3` | Poetry | `>=0.0.3, <0.0.4` |
  | `~2.3.1` | Poetry | `>=2.3.1, <2.4.0` |
  | `~2.3` | Poetry | `>=2.3.0, <2.4.0` |
  | `~2` | Poetry | `>=2.0.0, <3.0.0` |
  | `2.3.*`, `*` | Poetry | wildcard; `*` is any release |
  | `a, b` | both | intersection |

- **Rationale**: the same upgrade is asked as `poetry add werkzeug@^3.0`, `uv add "werkzeug>=3,<4"` or `pip install "werkzeug~=3.0"`; each must give the release the tool would install.
- **Alternatives**: answering only exact pins: misses most uv and Poetry questions.

## R12. Reading Python tool forms in a question (US5, FR-013, FR-015)

- **Markers**: commands (`uv add`, `uv pip install`, `pip install`, `pip3 install`, `python -m pip install`, `poetry add`, `pipenv install`, `pdm add`), tool names (`uv`, `Poetry`, `Pipenv`, `PDM`, `Hatch`) except in the package position, and file names (`pyproject.toml`, `uv.lock`, `poetry.lock`, `requirements*.txt`, `Pipfile`, `Pipfile.lock`, `pdm.lock`). npm markers or npm files in the same question → `needs_clarification`.
- **Lines**: PEP 508 requirement (`name[extras] specifier ; marker`), Poetry `name = "constraint"` or `name = { version = "constraint", ... }`, `poetry add name@constraint`, and lockfile entries (`name = "…"` followed by `version = "…"`).
- **Conda** (`conda install`, `mamba install`, `environment.yml`, conda-forge) → `out_of_scope`.
- **Not PyPI sources** (`git+`, `@ https://`, `path =`, `--index-url`, `--extra-index-url`) → `out_of_scope` naming the source.

## R13. Python dependency layouts the bot reads (US6, FR-018 to FR-020)

| Layout | Files | Installed version from | Direct dependencies from |
| --- | --- | --- | --- |
| uv | `uv.lock` + `pyproject.toml` | `uv.lock` `[[package]]` | `[project].dependencies`, `optional-dependencies`, `[dependency-groups]`, `[tool.uv].dev-dependencies` |
| Poetry | `poetry.lock` + `pyproject.toml` | `poetry.lock` `[[package]]` | `[tool.poetry.dependencies]` and `[tool.poetry.group.*.dependencies]`, or `[project]` (Poetry 2) |
| PDM | `pdm.lock` + `pyproject.toml` | `pdm.lock` `[[package]]` | `[project]`, `[tool.pdm.dev-dependencies]` |
| Pipenv | `Pipfile.lock` + `Pipfile` | `Pipfile.lock` `default` / `develop` | `Pipfile` `[packages]`, `[dev-packages]` |
| Hatch / PEP 621, no lock | `pyproject.toml` | pin, else unpinned (assumed: highest satisfying) | `[project]` |
| pip | `requirements*.txt`, `requirements/*.txt`, `-r` / `-c` includes | `==` pin, else unpinned | every line |
| setuptools | `setup.cfg` `install_requires`; `setup.py` literal list | pin, else unpinned | the list |

- Parsed with a TOML parser for lockfiles and `pyproject.toml` (a new bot dependency, needs approval) and text rules for the rest. `setup.py` is matched as text for a literal `install_requires=[...]`; anything computed is not checked. Nothing is executed.
- Monorepos: each directory with its own `pyproject.toml` or requirements file is one project.

## R14. Updating lockfiles in PRs (US6, FR-021)

- **Decision**: for a lockfile project, the PR updates the constraint in `pyproject.toml` (or `Pipfile`) and regenerates the lockfile with the tool's own command in the Action: `uv lock --upgrade-package <name>`, `poetry lock` (Poetry 2: `poetry lock --regenerate` only if needed), `pdm lock --update-reuse`, `pipenv lock`. The tool is installed by the Action from PyPI at a pinned version.
- **Risk**: resolving can build source distributions of dependencies, which runs their build code (not the repository's). Mitigation to decide before implementation: run the lock step with no secrets in the environment, network limited to PyPI, and binary-only resolution where the tool supports it (`uv lock` with `--no-build`); if that fails, the PR is not opened and the report says the lockfile must be regenerated by hand.
- **Alternative**: open PRs only for `requirements.txt` pins and report lockfile projects without a PR. Simpler and safe, but leaves uv and Poetry users with answers and no PR.
