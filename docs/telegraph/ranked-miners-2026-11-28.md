# Ranked miners check, 28 Nov 2026

Unpaid read of the live node (`GET https://devnode.telegraphprotocol.com/api/miners?intent=<id>`), 28 Nov 2026 about 15:30 UTC. Question: is there a ranked miner, other than the team's 7314, that the Action could buy package-release answers from by default, or that could write the `telegraph:fix` patch?

Rank and score are read from each miner's `scores[]` entry for the exact intent id. Descriptions are shortened.

## QUESTION_ANSWERING_GENERAL (17 registered, all `active`)

| Rank | Id | Name | What it answers |
| --- | --- | --- | --- |
| 1 | 9002 | TxLens | on-chain and market questions |
| 2 | 302 | ChainSight | "any request", general |
| 3 | 148004 | HN Ask QA | Hacker News Ask stories |
| 4 | 148006 | BBC QA Feed | BBC news |
| 5 | 148002 | Crossref QA | scholarly literature |
| 6 | 20260828 | PREFLIGHT Infrastructure Signals | infrastructure and on-chain signals |
| 7 | 7314 | Package Release Intelligence | **the team's miner**: what changed in an npm package between two versions |
| 7 | 148005 | HN Item QA | Hacker News items |
| 8 | 148010 | HN Best QA | Hacker News best stories |
| 8 | 148007 | World Bank QA Data | World Bank indicators |
| 9 | 148008 | IMF QA Indicators | IMF indicators |
| 10 | 4433 | LiveCert | sourced answers across 44 intents, general |
| 11 | 780031 | ZK Verbatim QA Proof Candidate | source-only QA candidate |
| 12 | 780019 | ZK Source-Excerpt QA Candidate | source-excerpt retrieval |
| 13 | 1900999019 | TextWire Question Answering | open-domain, language-model based |
| 14 | 7310082 | ZK Structured Source QA | capitals, authors, atomic numbers and similar facts |
| 17 | 148001 | OpenAlex QA | research works |

No miner other than 7314 is built for package releases. The general ones (302, 4433, 1900999019) are not specialised, and the Action needs a structured change list (version, kind, verbatim excerpt, source) to build a PR; a free-text answer is rejected as unusable and is still charged. Earlier paid evidence: CLI test buys from third-party QA miners on 3–4 Nov 2026 gave answers that were not useful, and 780019's answer on 25 Nov 2026 (`telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests`) and 27 Nov 2026 (`officialpaul/code-generator`) was unusable. Not re-tested with payment today.

Addendum, 30 Nov 2026: a live run on the team's Python project `borodedamie/content-place-api` bought 13 answers from 7310082 (ZK Structured Source QA), the fallback chosen for Python packages, at 0.01 USDC each. None was usable: 7 lacked the change list, 6 were "model unavailable (timeout)" error replies, all charged. 302 and 4433 remain untested.

## CODE_GENERATION_GENERAL (14 registered, all `active`)

| Rank | Id | Name | What it answers |
| --- | --- | --- | --- |
| 1 | 156010 | GHSA Code Advisories | GitHub security advisories |
| 2 | 156009 | Crossref Code Gen | scholarly works |
| 3 | 1900999002 | CodeWire Code Generation | writes code |
| 4 | 20260828 | PREFLIGHT Infrastructure Signals | infrastructure signals |
| 4 | 156003 | GitHub PR Code | GitHub PR source (score 0) |
| 5 | 9002 | TxLens | on-chain and market questions |
| 6 | 302 | ChainSight | general |
| 7–13 | 156005, 156006, 156004, 156001, 156002, 156007, 156008 | NPM / GitHub / OSV / OpenAlex code sources | package or repository metadata (score 0) |

CodeWire is still the only miner that writes code. It is the one the fix-stage gate bought from on 22–23 Nov 2026 (one patch that failed typecheck, then two "model unavailable" replies; [run 1](codegen-gate-2026-11-22/README.md), [run 2](codegen-gate-2026-11-23/README.md)).

Addendum, 2 Dec 2026: Telegraph has since renumbered every miner, so the ids above are out of date. Ours, `package-release-intel`, is now 5083 (was 7314); 7314 no longer exists. Read live with `GET /api/miners?intent=QUESTION_ANSWERING_GENERAL&status=active`.

## Result

Nothing has changed since the team's earlier decisions: the Action keeps asking miner 7314 first and falls back to ranked miners, and the `telegraph:fix` stage stays deferred until after the hackathon ([ADR 0002](../adr/0002-fix-stage-ranked-routing.md)). A paid probe of the general QA miners 302 and 4433 with one package-release question each (about 0.02 USDC each) would settle whether either returns a usable change list; it has not been run.
