# Contract: PyPI questions and answers

## Question

Free-form, as today. The ecosystem comes from a marker word:

| Question | Ecosystem |
| --- | --- |
| `What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?` | PyPI |
| `What changed in werkzeug from 2.3.8 to 3.0.6 on pypi.org?` | PyPI |
| `What changed in the PyPI package pip from 23.3 to 24.0?` | PyPI, package `pip` |
| `Python package urllib3 1.26.20 → 2.5.0 breaking changes` | PyPI |
| `What changed in zod from 3.23.8 to 4.0.0?` | npm (no marker, unchanged) |
| `What changed in the npm package zod from 3.23.8 to 4.0.0?` | npm |
| `requests 2.31.0 to 2.32.0 on npm or PyPI?` | `needs_clarification` |

The bot sends exactly: `What changed in the PyPI package <name> from <current> to <target>?`

## Answer

Same schema as 001. Differences for PyPI:

- `request.ecosystem` is `"PyPI"`; `request.package` is PyPI's spelling of the name (`Flask-SQLAlchemy`).
- `fromResolved` / `toResolved` use PyPI's spelling (`3.0`, `2.0.0rc1`), which may differ from the pin (`3.0.0`).
- Each change's `version`, `coverage.covered` / `notCovered` and source `versionFrom` / `versionTo` use the mapped form (`3.0.0`, `2.0.0-rc.1`): valid semver and valid PEP 440, equal under PEP 440 to PyPI's spelling.
- `coverage.unordered` (PyPI only, omitted when empty): published versions outside the supported format, as PyPI spells them, each `inside` the range or `maybe` in it; any entry makes coverage partial.
- The `registry` source links `https://pypi.org/pypi/<name>/json`.
- Advisories come from OSV's `PyPI` ecosystem.

## Bot (User Story 4)

- `migrationPrompt` adds `the PyPI package` for PyPI dependencies.
- `migrationAnswer.request.ecosystem` accepts `"npm" | "PyPI"`.
- For PyPI, the dependency match compares names by PEP 503 form and versions by PEP 440 equality, not exact strings (today: `entry.package === request.package && entry.currentVersion === request.fromResolved`).
- For PyPI, the change filter orders versions with `@renovatebot/pep440` (already a bot dependency), not `semver.valid` / `semver.gt`, which reject or throw on `3.0` and `2.0.0rc1`.
- The purchase for a PyPI dependency goes to 7314.
- The bot does not buy when the pin or target is outside the supported version subset: `out_of_scope` is billed (research R10).

## Billing

`found`, `not_found`, `needs_clarification` and `out_of_scope` are billed; `temporarily_unavailable` is not (registered `success_values`, research R10). An unknown PyPI project is `out_of_scope`, as for npm.
- `purchase.ts` no longer refuses 7314 for PyPI (`AskFailedError("Miner 7314 supports npm migrations only")`).
