# Quickstart: PyPI release answers

Run from the repository root, as in the [001 quickstart](../001-package-release-miner/quickstart.md).

```bash
pnpm --filter ./miner test               # unit + fixture tests, no network, no purchases
pnpm --filter ./miner dev                # http://localhost:3000/api/*
KEY=$(grep '^MINER_API_KEY=' miner/.env | cut -d= -f2-)
curl -H "X-Telegraph-Key: $KEY" "http://localhost:3000/api/answer?query=What%20changed%20in%20the%20PyPI%20package%20werkzeug%20from%202.3.8%20to%203.0.6%3F"
```

## Smoke checks

| Question | Expected |
| --- | --- |
| `What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?` | `found`, items cited from `CHANGES.rst` or GitHub releases |
| `What changed in the PyPI package urllib3 from 1.26.20 to 2.5.0?` | `found`, the 2.0.0 breaking changes |
| `What changed in the PyPI package Flask_SQLAlchemy from 2.5.1 to 3.1.1?` | `found`, request names `Flask-SQLAlchemy` |
| `What changed in the PyPI package no-such-project-xyz from 1.0 to 2.0?` | `out_of_scope` (unknown package, as for npm), no invented sources |
| `What changed in the PyPI package werkzeug from 1!2.0 to 3.0.6?` | `out_of_scope`, reason names the epoch |
| `I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?` | same request and changes as the plain werkzeug question (US5, after T043) |
| `poetry.lock has werkzeug 2.3.8, target 3.0.6` | same (US5, after T043) |
| `conda install werkzeug=3.0.6` | `out_of_scope`, conda is not PyPI (US5, after T043) |
| `What changed in zod from 3.23.8 to 4.0.0?` | byte-identical to the npm answer before the change |

## Benchmark

```bash
pnpm --filter ./miner bench              # npm set + 10 PyPI upgrades, writes miner/bench/report.md
```
