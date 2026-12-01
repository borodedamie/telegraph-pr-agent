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

### Questions in each Python tool's form (US5, SC-006)

Each tool form is an input adapter: all of these mean Werkzeug 2.3.8 → 3.0.6 and must give the same normalised request (PyPI, `werkzeug`, from 2.3.8, target constraint) and the same change list:

| Question | Tool form |
| --- | --- |
| `What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?` | plain PyPI |
| `I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?` | uv command, PEP 440 range |
| `poetry add werkzeug@~3.0.6 — we are on 2.3.8, what changes?` | Poetry command, tilde (`~3.0.6` is `>=3.0.6,<3.1.0`) |
| `pyproject.toml has "werkzeug>=2.3,<2.4"; what changes moving to werkzeug==3.0.6?` | PEP 621 line |
| `pyproject.toml: werkzeug = "~2.3" → upgrading to 3.0.6, what breaks?` | Poetry `pyproject.toml` line |
| `uv.lock: name = "werkzeug" version = "2.3.8". What changes in 3.0.6?` | `uv.lock` entry |
| `poetry.lock has werkzeug 2.3.8, target 3.0.6` | `poetry.lock` |
| `requirements.txt: werkzeug[watchdog]==2.3.8; python_version >= "3.8" → 3.0.6` | requirement line with extras and marker |
| `pip install "werkzeug~=3.0.0" from werkzeug==2.3.8` | pip command, compatible release |
| `Pipfile has werkzeug = "==2.3.8"; pipenv install werkzeug==3.0.6 — what breaks?` | Pipenv |
| `Pipfile.lock: "werkzeug": {"version": "==2.3.8"} → 3.0.6` | `Pipfile.lock` entry |
| `pdm add "werkzeug>=3.0.6,<3.1" — pdm.lock has werkzeug 2.3.8` | PDM command and `pdm.lock` |
| `[tool.hatch.envs.default] dependencies = ["werkzeug==2.3.8"]; moving to 3.0.6` | Hatch environment |
| `pylock.toml: name = "werkzeug" version = "2.3.8" → werkzeug==3.0.6` | PEP 751 lockfile entry |

Also tested: a package named like a tool (`What changed in the PyPI package uv from 0.4.0 to 0.5.0?` asks about uv; the same for `pip`, `poetry`, `hatch`, `pdm`).

A range resolves to the highest published PyPI candidate satisfying it under the miner's rules (research R11), on the day asked; this is not a reproduction of the tool's resolver, which also weighs Python version, platform, other dependencies and indexes. So `^3.0` means the newest 3.x (3.1.x today), not 3.0.6. SC-006 uses bounded forms (`<3.1`, `~3.0.6`, `~=3.0.0`, `~2.3`) so every row resolves to 2.3.8 → 3.0.6 against the recorded release list.

Out of scope: `conda install werkzeug=3.0.6`, `environment.yml`, `werkzeug @ git+https://…`, `--index-url https://private…`.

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
