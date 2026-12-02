# Feature Specification: PyPI release answers

**Feature Branch**: `002-pypi-release-answers`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Python support in miner 7314. Every Python answer bought so far (shuttle-gate on 25 Nov, content-place-api on 30 Nov, urllib3 and werkzeug) went to a fallback miner and was unusable, so Python purchases cost money for nothing. 7314 should answer 'what changed in this PyPI package from A to B' with the same sourced answer it gives for npm."

## Context

The PR Agent scans Python projects (exact `==` pins in `requirements*.txt`) but miner 7314 answers npm only. The bot therefore sends Python questions to other ranked miners. Evidence so far, recorded in the README evidence index and PR #86:

- `shuttle-gate` (25 Nov): one answer from miner 780019, not in the expected format, unusable.
- `content-place-api` (30 Nov): 13 answers from miner 7310082 at 0.01 USDC each; 7 had no `findings`, 6 were the miner's error reply "model unavailable (TimeoutError)". All charged, none usable, no paid PR.
- Since #84 an error reply ends the whole run ("Assessment run failed: urllib3 … werkzeug …").

This feature makes 7314 answer PyPI questions. The bot-side guard against bad fallback miners is a separate change and is not part of this spec.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sourced answer for a PyPI upgrade (Priority: P1)

A maintainer's Python project pins `werkzeug==2.3.8`, and 3.0.6 is out. The PR Agent asks 7314 "What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?" and gets the same kind of answer it gets for npm: breaking changes, deprecations and security fixes, each with the version, a verbatim excerpt and a link to the release notes, plus coverage of the releases in between.

**Why this priority**: This is the whole value. Without it Python purchases buy nothing usable.

**Independent Test**: Ask the question against the local miner with recorded PyPI and GitHub fixtures; the answer is `found`, each item's excerpt is a substring of the cited source, and coverage lists the releases from 2.3.8 (exclusive) to 3.0.6.

**Acceptance Scenarios**:

1. **Given** a PyPI package whose project links name a GitHub repository with release notes, **When** the miner is asked what changed between two published versions, **Then** it answers `found` with change items whose excerpts come verbatim from version-matched release material, and every source is linked.
2. **Given** a package that keeps its history in a reStructuredText changelog (`CHANGES.rst`, headings such as `Version 3.0.0` or `2.0.0 (2023-04-26)` over a line of `=` or `-`), **When** asked, **Then** the miner splits the changelog by version and cites the matching sections.
3. **Given** versions written the Python way (`3.1` for `3.1.0`, `2.0.0rc1`), **When** asked, **Then** the miner resolves them against the published versions and names them as PyPI lists them.
4. **Given** a package with no GitHub link and no changelog the miner can read, **When** asked, **Then** it answers `not_found` and says why, without inventing sources.

---

### User Story 2 - The question says which ecosystem (Priority: P1)

Package names overlap: `requests`, `six` and many others exist on both npm and PyPI. The question must say which one is meant, and old npm questions must keep their exact answers.

**Why this priority**: A wrong ecosystem gives a confident answer about the wrong package. Breaking existing npm answers would break every current install.

**Independent Test**: Ask the same name with and without a PyPI marker; the request in each answer names the right ecosystem, and the existing npm fixture answers are byte-identical to before.

**Acceptance Scenarios**:

1. **Given** a question naming "PyPI", "pypi.org" or "Python package", **When** parsed, **Then** the request's ecosystem is PyPI.
2. **Given** a question with no ecosystem marker, **When** parsed, **Then** it is treated as npm, exactly as today.
3. **Given** a question naming both npm and PyPI, **When** parsed, **Then** the miner asks for clarification.
4. **Given** the same package name and versions asked once for npm and once for PyPI, **When** both are answered, **Then** neither answer is served from the other's cache.

---

### User Story 3 - Security advisories for PyPI upgrades (Priority: P2)

The answer says which known advisories the upgrade fixes, which still affect the target, and which it introduces, as it does for npm.

**Why this priority**: Security is part of the answer contract, but release-note changes are what the PR needs first.

**Independent Test**: With recorded OSV responses for a PyPI package with a known advisory fixed between the two versions, the answer lists it as fixed by the upgrade.

**Acceptance Scenarios**:

1. **Given** an OSV advisory for the PyPI package whose fixed version lies between A and B, **When** asked, **Then** the advisory is reported as fixed by the upgrade.
2. **Given** an advisory whose version ranges cannot be ordered by the miner, **When** asked, **Then** it is reported with conclusion `unknown`, not guessed.

---

### User Story 4 - The PR Agent buys Python answers from 7314 (Priority: P2)

The bot sends Python questions to 7314 with the PyPI marker and accepts a PyPI answer.

**Why this priority**: Needed for the benefit to reach users, but it is a bot change in a separate module and can ship after the miner.

**Independent Test**: Bot unit tests build the PyPI question, route the purchase to 7314, accept a PyPI answer whose name and version spellings differ from the pin, and no longer raise "Miner 7314 supports npm migrations only".

**Acceptance Scenarios**:

1. **Given** a Python dependency, **When** the bot asks 7314, **Then** the question names the PyPI package and both versions.
2. **Given** a `found` PyPI answer, **When** the bot parses it, **Then** it matches the dependency by PEP 503 name and PEP 440 version (`Werkzeug==3.0.0` matches `werkzeug` 3.0), keeps the changes whose versions lie in the range by PEP 440 order, and builds findings as for npm.
3. **Given** a Python dependency, **When** the bot buys, **Then** the purchase goes to miner 7314 and the accepted answer is the one from that purchase.

---

### User Story 5 - Questions from every Python install method (Priority: P1)

Python projects are managed with uv, Poetry, pip, Pipenv, PDM or Hatch. Their users, and the coding assistants working for them, ask in that tool's words and paste that tool's lines: `uv add "werkzeug>=3"`, `poetry add werkzeug@^3.0`, `werkzeug = "^2.3"` from `pyproject.toml`, the `werkzeug` entry of `uv.lock` or `poetry.lock`, `werkzeug[watchdog]==2.3.8; python_version >= "3.8"` from `requirements.txt`. Each tool form is only an input adapter: every one becomes the same normalised request (ecosystem PyPI, PEP 503 name, from version, target constraint), and from there one pipeline answers. Forms outside the contract's table are rejected with a precise reason, not guessed. The miner covers **public PyPI packages**, whichever of these tools the asker uses; it does not reproduce any tool's resolver.

**Why this priority**: This is why the feature exists. Today most Python projects use uv or Poetry; a miner that only understands "the PyPI package X from A to B" misses how people actually ask.

**Independent Test**: The same upgrade (Werkzeug 2.3.8 → 3.0.6) asked in each form of the contract's table (plain PyPI, uv, Poetry, pip, Pipenv, PDM, Hatch, `pylock.toml`) resolves to the same normalised request and the same answer.

**Acceptance Scenarios**:

1. **Given** a question naming uv, Poetry, pip, Pipenv, PDM or Hatch by a command (`uv add`, `uv pip install`, `poetry add`, `pip install`, `pipenv install`, `pdm add`) or by a Python dependency file (`pyproject.toml`, `uv.lock`, `poetry.lock`, `requirements.txt`, `Pipfile`, `Pipfile.lock`, `pdm.lock`), **When** parsed, **Then** the ecosystem is PyPI, with no "PyPI" marker needed.
2. **Given** a version written as a PEP 440 specifier (`>=2.3,<3`, `~=2.3`, `==2.*`, `!=2.3.1`, `===2.3.8`) or a Poetry constraint (`^2.3`, `~2.3`, `2.3.*`, `*`), **When** resolved, **Then** it becomes the highest published PyPI candidate satisfying the constraint under the miner's rules (research R11: non-yanked, with files, pre-releases by the PEP 440 rule), and the answer says so in those words, not as "what the tool would install". A lockfile version in the question is used exactly as the starting point.
3. **Given** a requirement line with extras or an environment marker (`werkzeug[watchdog]==2.3.8; python_version >= "3.8"`), **When** parsed, **Then** extras and the marker are ignored and the package and version are read.
4. **Given** a pasted lockfile entry (`uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml`: `name` and `version`; `Pipfile.lock`: `"werkzeug": {"version": "==2.3.8"}`) or a declaration (PEP 621 `"werkzeug>=2.3,<3"`, Poetry `werkzeug = "^2.3"`, `Pipfile` `werkzeug = "==2.3.8"`, Hatch `[tool.hatch.envs.<name>] dependencies` entry), **When** asked what changes in a target version, **Then** the package and version are read from it.
5. **Given** a package whose name is also a tool name (`uv`, `pip`, `poetry`, `hatch`, `pdm`), **When** it is the package being asked about, **Then** it is read as the package, not as a marker.
6. **Given** a question about a conda package (`conda install`, `environment.yml`, conda-forge), **When** parsed, **Then** the answer is `out_of_scope`: conda packages are not PyPI releases.

---

### User Story 6 - Python packages in supported repository layouts are checked (Priority: P1, separate bot PR)

The PR Agent discovers dependencies from the supported public-PyPI Python project layouts (research R13: uv, Poetry, PDM, Pipenv, Hatch, PEP 621, `pylock.toml`, pip requirements, setuptools). Unsupported or unresolved sources are reported as not checked. Today it reads only exact `==` pins in `requirements*.txt` and skips everything else, so uv and Poetry projects, the most common modern layouts, get nothing. This story is an **inventory**: it finds packages and asks 7314 about them; it does not regenerate lockfiles.

**Why this priority**: Answers no one asks for are worthless. Without this, PyPI support in the miner never reaches a uv or Poetry project.

**Independent Test**: For one fixture repository per layout (research R13), the scan lists the same packages with the same installed versions as the tool itself would install, and the run asks 7314 about each outdated one.

**Acceptance Scenarios**:

1. **Given** a repository with `uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml` or `Pipfile.lock`, **When** scanned, **Then** each direct dependency's version is read from the lockfile (state `locked`), and direct dependencies are told apart from transitive ones using `pyproject.toml`, `hatch.toml` or `Pipfile`.
2. **Given** a repository with only declarations, **When** scanned, **Then** an exact pin is state `pinned`; a range is state `assumed`, with the highest PyPI candidate satisfying it shown as a candidate, never as the installed version.
3. **Given** dependencies of different kinds, **When** scanned, **Then** each is classified as `runtime`, `optional` (an extra), `development` (dependency group or dev section), `build` (`build-system.requires`), `environment` (a Hatch environment) or `unknown`, and all are listed.
4. **Given** a monorepo with several Python projects, **When** scanned, **Then** each project's files are read on their own.
5. **Given** a dependency from git, a URL, a local path or a private index, a `dynamic` dependency list in `pyproject.toml`, or a `setup.py` whose requirements are computed, **When** scanned, **Then** it is listed as not checked, with the reason, and nothing is bought for it.
6. **Given** an outdated dependency in a lockfile-managed project, **When** the run ends, **Then** the report names the declaration change and says the lockfile must be regenerated locally (for example `uv lock --upgrade-package werkzeug`); no PR is opened for it (research R14).

---

### Edge Cases

- Name spelling: `Flask-SQLAlchemy`, `flask_sqlalchemy` and `flask.sqlalchemy` are the same PyPI project. Lookup, cache keys and matching use the PEP 503 normalised name (`flask-sqlalchemy`); the answer names the project as PyPI spells it (`Flask-SQLAlchemy`).
- The package `pip` itself: `pip` is not an ecosystem marker, so "What changed in the PyPI package pip from 23.3 to 24.0?" asks about pip.
- Two-part versions (`3.1`) and pre-releases (`2.0.0rc1`, `1.0b2`, `1.0c1`, `1.0a` with an implicit `0`).
- Versions outside the supported subset (FR-003): epochs `1!2.0`; post releases in any spelling (`1.0.post1`, `1.0-1`, `1.0r1`, `1.0rev1`); dev releases; local versions; four or more release parts (`1.2.3.4`). Never guessed: an unsupported requested version gives `out_of_scope` naming the version and why. A published version the miner cannot order is listed as not covered when it is shown to be inside the range, as "unordered, may be in range" when that cannot be ruled out, and coverage is partial either way.
- A release with no files: not yanked, no publish date, never a default "from".
- Invalid names such as `-flask` or `flask-`: not a PyPI name, so the question asks for clarification.
- GitHub rate-limited or failing while the package does have a repository: `temporarily_unavailable` when nothing could be read, partial coverage when some sources were read. Never `not_found`, which claims the release notes do not exist.
- Yanked releases: still valid as "from" or "to" when named, never picked as a default "from".
- A release published with no files: it has no publish date and is treated like any version without a date.
- Project links that point to a docs site or to a GitHub organisation, not a repository.
- A monorepo where the GitHub releases cover several packages.
- A package also on npm with the same name, asked without a marker: answered as npm (today's behaviour).
- PyPI unreachable or rate-limited: `temporarily_unavailable`, not `not_found`, so Telegraph does not charge.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The miner MUST read the ecosystem from the question: "PyPI", "pypi.org" or "Python package", and the Python tool commands, names and files of FR-013, mean PyPI; the bare word "pip" is not a marker (it is also a package), but the command `pip install` is; no marker means npm; npm and PyPI markers together mean needs clarification.
- **FR-002**: For PyPI, the miner MUST resolve the package and both versions against PyPI's public project data, looking the project up by its PEP 503 normalised name and naming it in the answer as PyPI spells it.
- **FR-003**: The miner MUST order a defined PyPI subset: one to three release parts (optional `v` prefix, leading zeros normalised), stable or pre-release (`a`/`alpha`, `b`/`beta`, `rc`/`c`/`pre`/`preview`, with or without separators, implicit number `0`). Everything else is unsupported: epochs, post releases in every spelling (`.postN`, `-N`, `rN`, `revN`), dev releases, local versions, four or more release parts, numeric parts above `Number.MAX_SAFE_INTEGER`. An unsupported requested version MUST give `out_of_scope` with a reason naming the version and the rule. A published version the miner cannot order MUST NOT be claimed inside the range unless that can be established (research R1): one shown to be inside is listed as not covered, one that cannot be ruled out is listed as "unordered, may be in range", and either makes coverage partial.
- **FR-004**: When no "from" version is given, the miner MUST pick it the same way as for npm (the highest stable version below the target's line), skipping yanked releases and releases with no files. A release counts as yanked only when it has files and all of them are yanked.
- **FR-005**: The miner MUST find the source repository from the project's links (Source, Repository, Code, Changelog, Homepage), accepting only GitHub repository URLs.
- **FR-006**: For PyPI requests only, the miner MUST read GitHub releases and the changelog files in this order, first match wins and files are never combined: `CHANGES.rst`, `CHANGELOG.rst`, `HISTORY.rst`, `NEWS.rst`, `CHANGES.md`, `CHANGELOG.md`, `HISTORY.md`, `CHANGES.txt`, `docs/changes.rst`, `docs/changelog.rst`, `docs/history.rst`. Headings such as `Version 3.0.0` or `3.0.0 (date)` over a line of `=`, `-`, `~` or `^` MUST be recognised.
- **FR-007**: Every change item MUST keep today's evidence rule: its excerpt is an exact substring of the cited, version-matched source.
- **FR-008**: The miner MUST check OSV for the PyPI package, using both an advisory's explicit affected-version list (exact match after PEP 440 normalisation) and its ECOSYSTEM ranges (mapped per FR-003); an advisory that gives only a list MUST still be evaluated. A range event it cannot map MUST give conclusion `unknown`. Conclusions are the same as for npm.
- **FR-009**: The answer MUST name the ecosystem in its request, and the cache keys of PyPI answers MUST include the ecosystem.
- **FR-010**: npm questions MUST take exactly today's code path: PyPI-only changes (changelog list, heading forms, version mapping) are not applied to npm, npm cache keys stay as they are, and the processing version is not bumped. The existing npm fixture answers MUST be byte-identical; the live npm benchmark MUST give the same outcome and item count per case in a before-and-after run on the same day. **One intended exception (decided 1 Dec 2026):** the out-of-scope sentence "This miner answers questions about npm package upgrades only." becomes "This miner answers package upgrade questions for npm and PyPI.", because the old one is false once PyPI is answered. Out-of-scope answers are never cached, so no stored answer keeps the old text.
- **FR-011**: A PyPI outage, or a GitHub failure that leaves nothing readable, MUST produce `temporarily_unavailable`, which Telegraph does not charge (001 research R11: `status_path: outcome` with it outside `success_values`).
- **FR-013**: The miner MUST treat as PyPI markers the install commands `uv add`, `uv pip install`, `pip install`, `pip3 install`, `python -m pip install`, `poetry add`, `pipenv install`, `pdm add`, the tool names uv, Poetry, Pipenv, PDM and Hatch when they are not the package being asked about, and the files `pyproject.toml`, `hatch.toml`, `uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml`, `requirements*.txt`, `Pipfile` and `Pipfile.lock` (US5). A tool name that is the package being asked about (`uv`, `pip`, `poetry`, `hatch`, `pdm`) is the package, not a marker. A question that also names npm (or `package.json` and the npm lockfiles) needs clarification.
- **FR-014**: The miner MUST resolve PEP 440 specifier sets (`==`, `!=`, `<`, `<=`, `>`, `>=`, `~=`, `===`, `.*` wildcards, comma-joined) and Poetry constraints (`^`, `~`, `*`, `x.y.*`, comma-joined) to the highest published PyPI candidate satisfying them under the miner's rules: non-yanked, with files, and pre-releases excluded unless the constraint names one **or no final release satisfies it** (the PEP 440 rule). Constraint semantics follow research R11. A specifier no release satisfies is `not_found`, naming the closest releases. The answer states the requested constraint and the candidate it resolved to, and calls it a candidate, not what a package manager would install.
- **FR-015**: The miner MUST read package and version from: a PEP 508 requirement line (extras and environment markers ignored for the question); a `pyproject.toml` dependency (PEP 621 string, Poetry entry or inline table with `version`, Hatch environment `dependencies` / `extra-dependencies` entry); a `Pipfile` entry; and a lockfile entry from `uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml` (`name` and `version`) or `Pipfile.lock` (`"name": {"version": "==x"}`). Any other form is rejected with the reason.
- **FR-016**: A question about conda (`conda install`, `environment.yml`, conda-forge, mamba) MUST be `out_of_scope` with the reason that conda packages are not PyPI releases. A dependency from git, a URL, a local path or a private index named in the question MUST be `out_of_scope` with that reason.
- **FR-017**: npm questions MUST still parse exactly as before (FR-010): no new marker is read inside an npm question unless the question also names a PyPI marker, in which case it needs clarification.
- **FR-018**: The bot MUST discover dependencies in the supported layouts of research R13 and only those: lockfiles `uv.lock`, `poetry.lock`, `pdm.lock`, `pylock.toml` (PEP 751), `Pipfile.lock`; `pyproject.toml` (`[project].dependencies`, `optional-dependencies`, `[dependency-groups]`, `[build-system].requires`, `[tool.poetry]` dependencies and groups, `[tool.uv]` dev dependencies, `[tool.pdm]` dev dependencies, `[tool.hatch.envs.*]` `dependencies` and `extra-dependencies`); `hatch.toml`; `requirements*.txt` and `requirements/*.txt` (ranges, extras, markers, `-r` includes); `Pipfile`; `setup.cfg` `install_requires` and `extras_require`; literal `install_requires` and `extras_require` in `setup.py`. Anything else is reported as not checked.
- **FR-019**: Every dependency MUST carry a version state: `locked` (from a supported lockfile), `pinned` (exact version in a declaration) or `assumed` (an unpinned range; the highest PyPI candidate is shown as a candidate). Only `locked` and `pinned` are presented as the project's version. For an `assumed` dependency the bot buys nothing and opens no PR; it lists the dependency, its range and the candidate in a separate "not pinned" section of the run summary, and any advisory for the candidate is shown there, never as an advisory of the project's version.
- **FR-020**: Every dependency MUST carry a scope: `runtime`, `optional`, `development`, `build`, `environment` or `unknown`; all are listed. The bot buys explanations for direct dependencies in state `locked` or `pinned` whose scope is `runtime` or `development`, as it does today for `requirements-dev.txt` pins and npm `devDependencies` (no silent change for existing installs); `optional`, `build`, `environment` and `unknown` are listed without a purchase. Transitive lockfile entries are not bought for. A `-c` constraints file narrows versions but adds no dependency. Environment markers are kept as conditions on the dependency, not dropped. Git, URL, path and private-index sources, `dynamic` dependency fields and computed `setup.py` are listed as not checked with the reason.
- **FR-021**: The bot MUST NOT regenerate lockfiles or open update PRs for lockfile-managed Python projects in this feature. It reports the declaration change and that the lockfile must be regenerated locally (research R14). PRs stay limited to `requirements*.txt` exact pins, as today.
- **FR-022**: The scan never runs repository or dependency code: TOML and text files are parsed, `setup.py` is matched as text, and no package manager, build backend, plugin or script is invoked.
- **FR-012**: The bot MUST buy Python answers from miner 7314 with the PyPI marker and accept PyPI answers. For PyPI it MUST match the answer to the dependency by PEP 503 name and PEP 440 version equality (`Flask_SQLAlchemy==3.0.0` matches `Flask-SQLAlchemy` 3.0), and filter change versions by PEP 440 order, not semver, with the miner's interval (from exclusive, to inclusive). The bot MUST NOT buy when the pinned or target version is outside the FR-003 subset, because `out_of_scope` is billed (research R10) (User Story 4).

### Key Entities

- **Normalized request**: gains ecosystem `PyPI` next to `npm`; for PyPI, package is the name as PyPI spells it and versions are as PyPI lists them.
- **PyPI project record**: the reduced project data the miner keeps and hashes: name, versions with publish time and yanked flag, latest version, project links.
- **Release source**: unchanged; the registry source now points at PyPI for PyPI questions.
- **Version constraint** (US5): the requested from or to as written, an exact version or a PEP 440 / Poetry constraint, resolved to a candidate (research R11).
- **Scanned Python dependency** (US6, bot): project directory, source file, PEP 503 name, constraint as written, version state (`locked`, `pinned`, `assumed`), version or candidate, scope, environment markers, and a not-checked reason when it applies.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** (revised 1 Dec 2026: extraction quality and source coverage are measured separately):
  - **Quality, scored**: three upgrades whose release material is on GitHub (urllib3 1.26.20 → 2.5.0, Werkzeug 2.3.8 → 3.0.6, Flask 2.3.3 → 3.0.3), answered by the deployed miner with its model, against a gold set drafted from the changelogs and **reviewed by a team member, not by the model under test**. Over the combined reviewed breaking changes: recall at least 80% and precision at least 90% (the npm miner's thresholds, 001 SC-001 and SC-002), zero invalid quotes. The report gives TP, FP and FN counts with the percentages, because three cases make percentages unstable. This is an initial benchmark, not broad validation of PyPI answers.
  - **Negative control**: sshuttle 1.3.2 → 2.0.0 is `not_found` (no repository link).
  - **Source coverage, not scored**: the other six (SQLAlchemy, pydantic, Django, requests, pytest, Flask-SQLAlchemy) are probes. The report records, per case, whether the authoritative release material was found and read. Several keep their changelog only on a documentation site (docs.djangoproject.com, docs.sqlalchemy.org, pydantic.dev, docs.pytest.org), which this version does not read; their gaps are reported as unsupported sources, not as missing release notes.
- **SC-002**: No answer contains an excerpt that is not in its cited source (0 of all items).
- **SC-003**: The existing npm fixture answers are byte-identical to before the change, and the live npm benchmark gives the same outcome and item count per case in a same-day before-and-after run.
- **SC-004**: Each of the 10 benchmark answers (scored and probes) completes within the miner's 30-second function limit (`maxDuration` in `miner/vercel.json`); at least 9 of 10 complete within 20 seconds. Times are reported per case, not as a percentile.
- **SC-005**: The two Python upgrades from the failed run (urllib3 and werkzeug, as pinned in `borodedamie/content-place-api`) each get a `found` answer bought from 7314 through Telegraph: two paid purchases, about 0.04 test USDC in total, approved separately.
- **SC-006**: The Werkzeug 2.3.8 → 3.0.6 upgrade asked in every row of the contract's tool-form table (plain PyPI, uv, Poetry command and `pyproject.toml`, PEP 621, pip, Pipenv, PDM, Hatch, `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `pylock.toml`) resolves to the same package, `fromResolved`, `toResolved` and change list (`fromRequested` and `fromAssumed` differ where a row states the from-version as a range).
- **SC-007**: Every constraint form in research R11 resolves to the expected candidate in a table over a recorded release list, including a constraint that only a pre-release satisfies.
- **SC-008**: For one fixture repository per layout in research R13, the bot's scan lists every dependency with the right version state (`locked`, `pinned`, `assumed`) and scope, takes nothing from a `-c` file as a dependency, and lists every git, URL, path, private-index, dynamic or computed dependency as not checked. No package manager, build backend or repository script runs during the scan.

## Assumptions

- PyPI's public JSON project data is reachable without a key and is the source of truth for versions and publish times.
- Most Python projects worth upgrading link a GitHub repository; packages hosted elsewhere (GitLab, own site) get `not_found` in this version.
- The bot sends exact pinned versions, but people and coding assistants paste uv, Poetry and pip forms with ranges, extras and markers (US5).
- The question wording for npm stays as the bot sends it today; only the PyPI question adds a marker.
- Telegraph's ranking tests for the intent are general questions, so this feature does not change 7314's rank. It adds PyPI capability; it does not address ranking.
- The miner covers public PyPI packages whichever tool the asker uses: pip, uv, Poetry, Pipenv, PDM or Hatch (US5). Conda, private indexes, git, URL and path sources are out of scope (FR-016).
- The PR Agent bot finds dependencies only in `requirements*.txt` exact pins today. Reading the supported Python layouts is in scope (US6), shipped as its own bot PR after the miner. Regenerating Python lockfiles is cut: tools such as `uv lock --no-build` still build first-party and editable packages, which runs their build backend, so it cannot meet FR-022. It needs its own feature with an execution-security model.
