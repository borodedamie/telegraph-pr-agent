# Data model: PyPI release answers

Changes to [001 data model](../001-package-release-miner/data-model.md) only.

## NormalizedRequest

| Field | Before | After |
| --- | --- | --- |
| `ecosystem` | `"npm"` | `"npm" \| "PyPI"` |
| `package` | npm name | npm name, or PyPI name as PyPI spells it (`info.name`); lookup and cache keys use the PEP 503 form |
| `fromResolved`, `toResolved` | semver | in the answer, the published spelling (`3.1`, `2.0.0rc1`); inside the pipeline (ordering, cache key) the R1 semver form. Change items' `version` and coverage lists use the semver form (`3.1.0`, `2.0.0-rc.1`), which is also valid PEP 440, so the bot must compare PyPI versions by PEP 440, not semver |

Validation: for PyPI, `fromResolved` and `toResolved` must map to semver (R1); otherwise the answer is `out_of_scope` with a reason naming the version and the unsupported rule. A published version that does not exist is still `not_found`, as for npm.

## PyPI project record (new, reduced and hashed)

| Field | Source | Notes |
| --- | --- | --- |
| `name` | `info.name` | display name |
| `versions` | keys of `releases` that map (R1) | semver forms, ascending |
| `spelling` | | semver form → PyPI's spelling, where they differ |
| `unordered` | keys of `releases` that do not map | as PyPI spells them; placed per R1 |
| `ecosystem` | | `"PyPI"`; switches GitHub retrieval to the PyPI tag, changelog-name and heading rules |
| `time` | earliest `upload_time_iso_8601` per release | missing for releases without files |
| `dist-tags.latest` | `info.version` | |
| `repository` | first GitHub URL from `project_urls`, then `home_page` (R4) | `{ type: "git", url }` or `null` |
| `homepage` | `project_urls.Homepage` or `home_page` | used by `findSiteGuide` |
| `yanked` | versions with at least one file, all of them yanked | never a default "from"; a release with no files is not yanked |
| `noFiles` | versions with no files | no time; never a default "from" |

The record has the packument fields `github.ts` reads, so the type `Packument` gains only optional fields (`ecosystem`, `spelling`, `yanked`, `noFiles`, `unordered`); npm packuments never set them, so their reduced text and hashes are unchanged.

## Coverage

Gains `unordered: { version, placement: "inside" | "maybe" }[]`, PyPI only and omitted when empty (R1). Any entry sets `complete: false`.

## ReleaseSource

Unchanged. For PyPI the `registry` source URL is `https://pypi.org/pypi/<name>/json`, trust `official`.

## Version constraint (US5)

| Field | Meaning |
| --- | --- |
| `fromRequested`, `toRequested` | as written: an exact version (`2.3.8`), a PEP 440 specifier set (`>=2.3,<3`) or a Poetry constraint (`^2.3`, `~2.3`) |
| `fromResolved`, `toResolved` | an exact or lockfile version as given; a constraint becomes the highest published PyPI candidate satisfying it (research R11) |
| `fromAssumed` | true when the from-version came from a constraint or was defaulted, not stated exactly |

The answer text names a constraint's result as "highest PyPI candidate satisfying it", never as what a package manager installs.

## Scanned Python dependency (US6, bot)

| Field | Values |
| --- | --- |
| `project` | directory of the project (one per `pyproject.toml`, `Pipfile` or requirements file) |
| `source` | the file it was read from |
| `name` | PEP 503 name |
| `constraint` | as written, or null for a lockfile-only entry |
| `state` | `locked`, `pinned`, `assumed` |
| `version` | the locked or pinned version; for `assumed`, the candidate |
| `scope` | `runtime`, `optional`, `development`, `build`, `environment`, `unknown` |
| `markers` | environment markers, kept as written |
| `notChecked` | null, or the reason (git, URL, path, private index, dynamic, computed) |

## Cache keys

- `answerKey`: npm requests hash the whole request as before (they already carried `ecosystem: "npm"`), so npm keys do not change. PyPI requests hash the ecosystem, the PEP 503 name, `fromResolved`, `toResolved` and whether the from-version was assumed, not the requested forms: every form of one upgrade shares one cached answer, and a hit restates `fromRequested` / `toRequested` and the "Requested … resolved …" line for the asker (R6).
- `repeatKey`: adds `ecosystem` to the hashed identity only for PyPI; npm keys do not change.
- Processing version stays `p10` (research R7).
