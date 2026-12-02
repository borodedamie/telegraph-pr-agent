# PyPI fixtures

Recorded on 1 Dec 2026 from `https://pypi.org/pypi/<name>/json`. Each file keeps only what the miner reads:
`info.name`, `info.version`, `info.project_urls`, `info.home_page`, and per release one summary file entry
(`upload_time_iso_8601` = the earliest upload of that release, `yanked` = every file yanked). A release with no
files keeps an empty list. `no-such-project-xyz-telegraph` returned 404 on the same day.

## Benchmark upgrades (spec SC-001)

Every version below was checked as published on 1 Dec 2026.

| Package (PyPI spelling) | From | To | Source repository from project links |
| --- | --- | --- | --- |
| urllib3 | 1.26.20 | 2.5.0 | `Code`: github.com/urllib3/urllib3 |
| Werkzeug | 2.3.8 | 3.0.6 | `Source`: github.com/pallets/werkzeug |
| Flask | 2.3.3 | 3.0.3 | `Source`: github.com/pallets/flask |
| SQLAlchemy | 1.4.54 | 2.0.36 | `Source Code`: github.com/sqlalchemy/sqlalchemy |
| pydantic | 1.10.19 | 2.10.0 | `Source`: github.com/pydantic/pydantic |
| Django | 4.2.17 | 5.0.10 | `Source`: github.com/django/django |
| requests | 2.31.0 | 2.32.3 | `Source`: github.com/psf/requests |
| pytest | 7.4.4 | 8.3.4 | `Source`: github.com/pytest-dev/pytest |
| Flask-SQLAlchemy | 2.5.1 | 3.1.1 | `Source Code`: github.com/pallets-eco/flask-sqlalchemy |
| sshuttle | 1.3.2 | 2.0.0 | none: no `project_urls`, no `home_page` (expected `not_found`) |

## Edge cases present in the real data

- No files: Django 1.0.1–1.1.2, urllib3 0.3–0.4.1, Werkzeug 0.10.3, requests 0.0.1, 0.12.01, 2.15.0, sshuttle 0.77.
- All files yanked: requests 2.32.0 and 2.32.1, urllib3 1.25, 1.25.1, 2.0.0 and 2.0.1, pydantic 1.10.3 and 2.12.1, pytest 8.1.0, SQLAlchemy 1.4.33, 1.4.34 and 2.0.5, Django 4.2.12 and 5.0.5.
- Outside the supported version subset: SQLAlchemy `2.0.5.post1` (inside 1.4.54 → 2.0.36), requests `2.34.0.dev1`.

## Related fixtures

- `../github/werkzeug.*`, `../github/urllib3.*`: GitHub releases (one page each, 55 and 59 releases), the `HEAD` tree
  limited to `docs/` and changelog blobs, and `CHANGES.rst`.
- `../osv/pypi-<name>@<version>.json`: OSV `/v1/query` responses for the PyPI ecosystem.
- `../osv/pypi-list-only.json`: **derived**, not recorded. `GHSA-29vq-49wr-vm6x` from `pypi-werkzeug@2.3.8.json`
  with its `ranges` removed, because no real PyPI advisory found gives only a version list. Its list contains both
  2.3.8 and 3.0.6.

## Synthetic fixtures

Hand-written, not recorded, for cases the real data does not combine in one project:

- `synthetic-pyproj.json`: project `PyProj` (repository `example/pyproj`), with two-part versions (`2.0`, `3.0`),
  a pre-release (`3.0rc1`), an epoch (`1!0.5`), post and dev releases on every side of 1.0 → 2.0 (`0.9.post1`,
  `1.0.post1`, `1.5.post1`, `2.0.dev1`), an all-yanked release (`2.1`) and a release with no files (`2.2`). Its
  project links also hold a GitHub sponsors link that is not the source repository.
- `../github/pyproj.CHANGES.rst`: its changelog, with `Version X` headings underlined by `-`.
