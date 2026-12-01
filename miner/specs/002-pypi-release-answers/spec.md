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

- **FR-001**: The miner MUST read the ecosystem from the question: "PyPI", "pypi.org" or "Python package" mean PyPI (not "pip", which is also a package name); no marker means npm; both mean needs clarification.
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
- **FR-012**: The bot MUST buy Python answers from miner 7314 with the PyPI marker and accept PyPI answers. For PyPI it MUST match the answer to the dependency by PEP 503 name and PEP 440 version equality (`Flask_SQLAlchemy==3.0.0` matches `Flask-SQLAlchemy` 3.0), and filter change versions by PEP 440 order, not semver, with the miner's interval (from exclusive, to inclusive). The bot MUST NOT buy when the pinned or target version is outside the FR-003 subset, because `out_of_scope` is billed (research R10) (User Story 4).

### Key Entities

- **Normalized request**: gains ecosystem `PyPI` next to `npm`; for PyPI, package is the name as PyPI spells it and versions are as PyPI lists them.
- **PyPI project record**: the reduced project data the miner keeps and hashes: name, versions with publish time and yanked flag, latest version, project links.
- **Release source**: unchanged; the registry source now points at PyPI for PyPI questions.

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

## Assumptions

- PyPI's public JSON project data is reachable without a key and is the source of truth for versions and publish times.
- Most Python projects worth upgrading link a GitHub repository; packages hosted elsewhere (GitLab, own site) get `not_found` in this version.
- The bot keeps sending exact pinned versions, so ranges and markers are rare in practice.
- The question wording for npm stays as the bot sends it today; only the PyPI question adds a marker.
- Telegraph's ranking tests for the intent are general questions, so this feature does not change 7314's rank. It adds PyPI capability; it does not address ranking.
- Python projects managed with uv or Poetry (`uv.lock`, `poetry.lock`, `pyproject.toml`) are not scanned by the bot today: it reads only exact `==` pins in `requirements*.txt`. The miner answers the question whatever file the version came from; scanning those lockfiles is a separate bot feature, out of scope here.
