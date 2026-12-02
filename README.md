# Telegraph PR Agent

A GitHub Action that keeps your dependencies up to date when your coding model can't know
what changed. For each dependency released after your model's training cutoff it buys a
sourced answer ("what changed between version A and B?") from a miner on
[Telegraph](https://anjoman.ai/docs/introduction), then opens a PR with the breaking changes,
their migration steps and the lines in your repository that use them. Every purchase is
recorded with its receipt, and the dashboard shows the spend and the **cost per merged PR**.

- **Dashboard:** https://telegraph-pr-agent.vercel.app
- **Install:** [5 minutes](#install-in-your-repository-5-minutes), testnet only
- Built for the Telegraph Hackathon Season II, mission [Model Economy](https://hackathon.telegraphprotocol.com/missions/model-economy)

> **Works with:** a single JavaScript/TypeScript project (npm, pnpm, Yarn or Bun lockfile in its
> root) whose dependencies all come from the npm registry. **Not yet:** monorepos (workspaces),
> projects with any `github:`, URL or `file:` dependency (the bot then skips every package), private
> repositories, other languages. Python is limited to exact `==` pins in `requirements*.txt`; since 2 Dec 2026 (#88)
> its answers come from our miner too. New here? Follow the [tutorial](docs/TUTORIAL.md), which
> starts from a test project known to work.

> **Testnet prototype.** Payments are Ethereum Sepolia test USDC, which is not revenue. Most
> purchases come from the team's own installations, and the miner bought from (5083, formerly 7314) is also the
> team's, so those are related-party tests. In team repositories 2 paid bot PRs have been merged
> (cost per merged PR 0.96 USDC, n=2). Four developers outside the team ran the bot on their own
> repositories and merged 32 of its paid PRs. Three of them (`linda-ochem/temp`, `shadrxcc/porncrit-fe`,
> `officialpaul/code-generator`) used team testnet wallets, so those 41 purchases are team-funded,
> related-party spend, not outside demand. Two paid from their own wallets: one 0.01 USDC answer on
> 25 Nov (unusable, no PR), and `shadrxcc`, returning on a second repository on 27–28 Nov, deposited
> 0.80 USDC, bought 21 answers and merged 12 of the paid PRs (footnote ⁷). Figures: [evidence index](#evidence-index-every-repository-running-the-bot).

## Demo

<video src="docs/demo.mp4" controls playsinline width="100%"></video>

## How it works

| Stage | What happens | State |
| --- | --- | --- |
| Scan | On a push that changes dependency files, or a manual run, read installed versions from the lockfile (npm, pnpm, Yarn, Bun) or exact Python pins, and find newer stable releases on npm/PyPI | works |
| Learn | For each release after `MODEL_CUTOFF`, buy one `QUESTION_ANSWERING_GENERAL` answer, from our miner first (5083, formerly 7314), then ranked miners | works with per-call `exact` payment (live, 8 and 11 Nov 2026) and with escrow payment, needed since 20 Nov 2026 (live from the Action since 20 Nov 2026; 156 of the 171 event-window purchases) |
| Report | Open one PR per package and target version (never duplicated), listing what changed and where the repository uses it. Releases on or before the cutoff get a free PR with links, no purchase | works |
| Account | Record every attempt, purchase, PR proposal, merge and close on the repository's `ledger` branch; the dashboard computes cost per merged PR | works; 34 paid PRs merged: 2 in team repos (21 Nov), 32 by three outside developers (22, 27 and 28 Nov) |
| Fix | After a maintainer adds `telegraph:fix`, generate the migration patch and run the repository's tests in a job without secrets | not built: the gate failed on 22–23 Nov (the only code-writing miner gave one failing patch, then two outages; [SPEC §2.9](docs/SPEC.md)). PRs offer the call-site report instead |

A human reviews and merges; the bot never merges. The bot uses no LLM: its knowledge comes from
Telegraph miners ([SPEC §2](docs/SPEC.md)).

## Install in your repository (5 minutes)

Runs on testnet: payments are Ethereum Sepolia test USDC. Nothing here spends real money.

**1. Check your repository fits.**

- Public repository. Private ones fail closed before any purchase.
- Standalone projects with npm `package-lock.json` v2/v3, pnpm `pnpm-lock.yaml` v6/v9,
  Yarn Classic/modern `yarn.lock`, or Bun text `bun.lock`; and/or Python exact pins
  (`name==1.2.3`) in `requirements*.txt` or `requirements/*.txt`. Not yet supported: `uv.lock`
  and `poetry.lock` (workaround: `uv export --no-hashes --format requirements-txt -o
  requirements.txt`). Workspaces remain excluded. Install the matching package manager on the action runner first.

**2. Repository settings (the step most often missed).** Settings → Actions → General →
Workflow permissions: tick **Allow GitHub Actions to create and approve pull requests** and
click **Save**. Without it the run buys its answers and then fails with a 403 when opening
PRs; tick it and re-run, and the saved answers are reused with nothing bought again. The Action creates a
`ledger` branch on first use; a branch protection rule covering every branch would block it.

**3. One secret.** Settings → Secrets and variables → Actions → New repository secret:

| Secret | Value |
| --- | --- |
| `TELEGRAPH_EVM_PRIVATE_KEY` | Private key (`0x` followed by 64 hex characters) of a dedicated, low-balance wallet holding Sepolia test USDC (`0xcc194e1a843B658526D0D5C431f670028582Ae17`, chain `11155111`) and a little Sepolia ETH for the deposit below. Each answer costs about 0.02 USDC. |

**Funding the wallet (free, testnet).** Create a new wallet for this; never reuse one that holds
anything real. Commands below use Foundry's `cast` ([install](https://getfoundry.sh/)). No
terminal? The tutorial does the same in the browser with MetaMask and Remix:
[Part B in the browser](docs/TUTORIAL.md#part-b-in-the-browser-instead-metamask-and-remix).

- **Create the wallet** and keep its key in your terminal session for the commands below. The
  key starts with `0x`; the Action rejects one without it.

```sh
cast wallet new            # prints an Address and a Private key
export TELEGRAPH_EVM_PRIVATE_KEY=<the Private key>
```

- **Sepolia ETH for gas:** a few transactions need about 0.001 ETH. Free from the
  [Google Cloud Sepolia faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia).
  Check it arrived with `cast balance <wallet address> --ether --rpc-url https://ethereum-sepolia-rpc.publicnode.com`.
- **Test USDC:** the Sepolia test token has an open `mint`, so any wallet can mint its own. For
  example 1 USDC (`1000000`, 6 decimals) to the wallet's address:

```sh
cast send 0xcc194e1a843B658526D0D5C431f670028582Ae17 "mint(address,uint256)" <wallet address> 1000000 \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com --private-key "$TELEGRAPH_EVM_PRIVATE_KEY"
```

**3b. Deposit test USDC into Telegraph escrow (one time).** Since 20 Nov 2026 Telegraph takes
payment on Sepolia only from a pre-funded escrow balance, so the wallet above needs a deposit
before the first purchase. Without one, every call is refused and nothing is charged. Two
transactions from that wallet: approve the escrow contract to take the USDC, then deposit it.
For example 0.20 USDC (`200000`, 6 decimals; about 10 answers) with Foundry's `cast`:

```sh
cast send 0xcc194e1a843B658526D0D5C431f670028582Ae17 "approve(address,uint256)" \
  0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b 200000 \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com --private-key "$TELEGRAPH_EVM_PRIVATE_KEY"
cast send 0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b "depositUSDC(uint256)" 200000 \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com --private-key "$TELEGRAPH_EVM_PRIVATE_KEY"
```

Run the deposit after the approve has confirmed (`cast send` waits for it). If the deposit
reverts with "insufficient allowance", the RPC hasn't caught up yet: wait a few seconds and run it
again. Check the balance at `https://devnode.telegraphprotocol.com/v1/ledger/account/<wallet address>`
(`available`). Telegraph's guide, including withdrawal:
[escrow inference](https://anjoman.ai/docs/using/escrow-inference).

**4. Repository variables** (same page, Variables tab). The cutoff is your coding model's
training cutoff: only dependency releases published after it are bought.

| Variable | Required | Example |
| --- | --- | --- |
| `MODEL_CUTOFF` | yes | `2026-01-01` |
| `MODEL_CUTOFF_SOURCE_URL` | yes | HTTPS page that documents or explains the cutoff |
| `MODEL_CUTOFF_STATUS` | yes | `provider-documented` or `team-assumed` |
| `MODEL_PROVIDER` | no | your coding model's provider, e.g. `anthropic`; never `telegraph` |
| `MODEL_ID` | no | the exact coding model your team uses; never a miner id. Set both or neither; with neither, the cutoff must be `team-assumed` |
| `PREFERRED_MINER_ID` | no | miner tried first; defaults to `7314`, which means our miner under its current id (5083 since Telegraph renumbered miners in Dec 2026) |
| `MERGE_BRANCHES` | no | branches besides the default whose merges count, e.g. `release/*` |
| `MONTHLY_BUDGET_USDC` | no | cap across all runs in a calendar month (UTC), e.g. `1` |

**5. Two workflow files.** Copy both. They reference this Action by its major tag,
`borodedamie/telegraph-pr-agent@v1`, which follows the latest v1.x release.

`.github/workflows/telegraph-dependency-updates.yml`, scans and opens PRs (change
`main` if your default branch has another name):

```yaml
name: Telegraph dependency updates

on:
  push:
    branches: [main]
    paths: ['**/package.json', '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/bun.lock', '**/requirements*.txt', 'requirements/**']
  workflow_dispatch:

concurrency:
  group: telegraph-dependency-updates-${{ github.repository }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  update-dependencies:
    if: github.ref_type == 'branch' && github.event.deleted != true && !startsWith(github.ref_name, 'fix/telegraph-dependency-')
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4
        with:
          ref: ${{ github.ref_name }}
          persist-credentials: false
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
        with:
          node-version: 24
      - uses: borodedamie/telegraph-pr-agent@v1
        with:
          monthly-budget-usdc: ${{ vars.MONTHLY_BUDGET_USDC }}
        env:
          TELEGRAPH_EVM_PRIVATE_KEY: ${{ secrets.TELEGRAPH_EVM_PRIVATE_KEY }}
          GITHUB_TOKEN: ${{ github.token }}
          MODEL_CUTOFF: ${{ vars.MODEL_CUTOFF }}
          MODEL_PROVIDER: ${{ vars.MODEL_PROVIDER }}
          MODEL_ID: ${{ vars.MODEL_ID }}
          MODEL_CUTOFF_SOURCE_URL: ${{ vars.MODEL_CUTOFF_SOURCE_URL }}
          MODEL_CUTOFF_STATUS: ${{ vars.MODEL_CUTOFF_STATUS }}
          PREFERRED_MINER_ID: ${{ vars.PREFERRED_MINER_ID || '7314' }}
```

`.github/workflows/telegraph-pr-outcomes.yml`, records each closed dependency PR (merged or
not) on the ledger, which is what cost per merged PR is computed from. It checks out your
default branch, never the PR's code, and has no wallet key:

```yaml
name: Telegraph PR outcomes

on:
  pull_request_target:
    types: [closed]

permissions:
  contents: read

jobs:
  record-outcome:
    if: github.event.pull_request.head.repo.full_name == github.repository && startsWith(github.event.pull_request.head.ref, 'fix/telegraph-dependency-')
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: read
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4
        with:
          ref: ${{ github.event.repository.default_branch }}
          persist-credentials: false
      - uses: borodedamie/telegraph-pr-agent@v1
        with:
          merge-pr-number: ${{ github.event.pull_request.number }}
          merge-branches: ${{ vars.MERGE_BRANCHES }}
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

A merge counts toward cost per merged PR only when it lands on your default branch, or on a
branch matching the optional `MERGE_BRANCHES` variable (e.g. `release/*`) if you ship from
release branches. A dependency PR merged anywhere else, such as a test branch, is recorded as
closed: its spend stays in the total but it is not counted as merged.

**6. Run it.** Actions → Telegraph dependency updates → Run workflow. With no dependency
released after your cutoff it ends with "no purchase made" and spends nothing. Otherwise
it buys one answer per package and opens one PR per update. Before buying, it checks that the package manager can install the target next to your current dependencies; an upgrade it refuses (for example `react-dom` 19 while `react` is still 18) is skipped with npm's reason and nothing is bought. Upgrade the package it depends on first, and the next run picks it up. PRs open ready for review (add
`draft-prs: "true"` under `with:` to open drafts instead); review it, run your CI,
merge or close it. Each PR starts with **What changed**: the documented breaking changes,
deprecations and security fixes between your version and the target, breaking changes
first, each with its migration step and a quote from the release notes. Below it, **Where
this repository uses what changed** links every line (pinned to the scanned commit) where a
tracked source file that imports the package uses a name quoted in a breaking change or
deprecation. It is a text search, not a type check. Live since 26 Nov 2026 (for example
`borodedamie/csr-roadmap` #1, and 10 of the PRs merged in `shadrxcc/lifelineai`).

Newer releases on or before your cutoff are within your model's knowledge, so nothing is
bought for them: the bot still opens a free PR for each (up to 5 per run, `max-free-prs`;
`"0"` turns them off), stating the release date and the cutoff and linking the registry page
and the release notes. An upgrade already proposed is not proposed again. Releases with an
unknown date are only listed in the run log as skipped. Free PRs and their merges are marked
`free` on the ledger and the dashboard counts them on their own line; they never enter cost
per merged PR. Live-tested on the gRPC-tutorial fixture repository (three free PRs, no purchase).

For npm packages a free PR also shows **What changed** and **Where this repository uses what
changed**, like a paid PR. The bot reads the release notes itself with our miner's rules pass
(`miner/src`), run inside the Action with no model, no wallet and only the run's
`GITHUB_TOKEN` for GitHub's API. Rules alone catch less than the paid answer, which adds a model
pass: notes the rules can't parse are skipped, and the PR then keeps just the links. PyPI free
PRs keep just the links. Live since 21 Nov 2026 (for example `codexempire/web-crawler` #2 and `codexempire/crypto-giant` #2).

**7. See the spend.** `https://telegraph-pr-agent.vercel.app/?repo=OWNER/REPO` reads your
repository's `ledger` branch: every purchase with its receipt and signal (and its transaction for per-call `exact` payments; escrow purchases settle per Telegraph epoch and have no transaction of their own), and
cost per merged PR once a dependency PR has merged. You don't need to build the URL: each
run that buys prints it on the run page, and every dependency PR ends with it.

Limits by default: 0.10 USDC per call and 2 USDC per run (`max-price-per-call-usdc`,
`budget-cap-usdc` inputs). A payment stuck mid-flight blocks a repeat purchase for that
package until it is reconciled with [reconcile-attempt.yml](.github/workflows/reconcile-attempt.yml) (copy it
and change `uses: ./` to `uses: borodedamie/telegraph-pr-agent@v1`).

Configuration details, ledger behaviour, supported lockfiles and their limits: [docs/ACTION.md](docs/ACTION.md).

## Status

Status is a snapshot, not a promise.

| Item | Value |
| --- | --- |
| Escrow payment in the Action | #52, merged 20 Nov 2026: pays from Telegraph escrow when the node offers no `exact` payment. `@v1` serves it (the `v1` tag includes releases v1.2.0 and v1.3.0). First escrow purchase from the Action: 20 Nov 2026 18:36 UTC in `lemind/onewallet-radar`; every purchase since then has been paid from escrow |
| Escrow payment, live | 20 Nov 2026: a paid escrow call to miner 7314 from a script with the same signing as the Action returned HTTP 200 and was recorded by Telegraph in epoch 18 |
| Last live purchase with a transaction (this repository) | 11 Nov 2026, from the Action: 0.02 USDC to the team's own miner 7314 (`our_choice`) for `@renovatebot/pep440` 4.2.4 → 6.0.0 ([tx](https://sepolia.etherscan.io/tx/0xa3c9d78b8183f499959a2c4ed138c7e358ffdefb0a97527d6c32ffef1955e954)). The answer was marked useful and opened draft PR #27, closed without merging to test merge accounting |
| Last live contract check (no payment) | 14 Nov 2026, unsigned and unpaid catalogue and quote check: [preflight snapshot](docs/telegraph/four-package-tests-preflight-2026-11-14.json) |
| Purchases in other installations | see each repository's dashboard in the [evidence index](#evidence-index-every-repository-running-the-bot) |
| Package-release miner | Miner 5083, formerly 7314 (`package-release-intel`, `QUESTION_ANSWERING_GENERAL`, 0.02 USDC), at `https://telegraph-pr-miner-n30sk.vercel.app`, registered since 6 Nov 2026. Engine routing sends this kind of question to another intent (`WEB_SEARCH_GENERAL`), so buyers ask it by id ([renumbering snapshot](docs/telegraph/miners-renumbered-2026-12-03.md)). Answers what changed in an npm or PyPI package between two versions (PyPI since 1 Dec 2026, #87), each change with a verbatim quote and its source. Benchmark, npm only: 82.6% of reviewed breaking changes with an LLM judge (67.1% by word matching), every quote checked; PyPI has a provisional live check, not a benchmark ([miner/bench/pypi-live-2026-12-01.md](miner/bench/pypi-live-2026-12-01.md)). Details: [miner/README.md](miner/README.md) |
| Not done yet | the `telegraph:fix` stage (not built: the gate failed, [SPEC §2.9](docs/SPEC.md)) |

## For reviewers and the hackathon submission

To be filled in as each item exists; nothing below is claimed yet.

| Item | Status |
| --- | --- |
| Tested commit and public repository | this repository; CI (`test.yml`) runs the offline tests and checks the Action bundle on every push and PR, so any commit on `main` has a test run in the Actions tab |
| Public dashboard URL | https://telegraph-pr-agent.vercel.app: all known installations, team and outside totals split (`?repo=owner/name` for one repository) |
| Testnet and token in use | from the live 402 challenge; Ethereum Sepolia test USDC as of 2 Nov 2026 |
| One command for a new realistic input | done: fork [`borodedamie/telegraph-fix-fixture`](https://github.com/borodedamie/telegraph-fix-fixture), add the wallet secret, then **Actions → Telegraph dependency updates → Run workflow** ([tutorial](docs/TUTORIAL.md) A1 and D1). Live on the fixture on 23 Nov 2026: one purchase for `zod` 3 → 4.6.7 and its PR #2. Outside developers have since run the same steps on their own repositories (evidence index) |
| No-post-cutoff, no-spend case | done live on [`borodedamie/grpc-tutorial`](https://github.com/borodedamie/grpc-tutorial) on 17 Nov 2026: a run with nothing new past the cutoff made no payment attempt (its ledger has no attempt or purchase rows that day) and opened 3 free PRs (#5–#7) for releases before the cutoff. Offline test: no purchase or PR when no dependency is past the cutoff |
| Failing typecheck, no push case | not applicable: the `telegraph:fix` stage was not built. The gate's own check shows a failing patch being rejected ([run 1](docs/telegraph/codegen-gate-2026-11-22/README.md)) |
| Event-period receipts, signal links, transactions, ledger export | Across all installations: see the [evidence index](#evidence-index-every-repository-running-the-bot) below. For this repository alone, the dashboard's **Download evidence CSV** plus the raw `ledger.jsonl`. As of 19 Nov 2026: 4 purchases (0.06 USDC): two CLI test buys from third-party miners (3 and 4 Nov, answers not useful) and two Action assessments from the team's own miner 7314 (8 and 11 Nov, `our_choice`, self-purchases, not independent adoption) |
| 2–5 minute demo | [demo.mp4](docs/demo.mp4) |
| Five-question commercial summary | [below](#commercial-summary) |
| Public updates (at least three, separate dates) | five, on five dates, plus a Discord post. Three on X by a team member ([@Ovah_LK](https://x.com/ovah_lk)), on three dates: [14 Nov 2026](https://x.com/ovah_lk/status/2121465858749087985), a thread on how the bot works and its honest testnet status (3 purchases, 0.04 test USDC, no merged PR yet); [22 Nov](https://x.com/ovah_lk/status/2124484670817509655), the bot at work on `borodedamie/code-generator`; [24 Nov](https://x.com/ovah_lk/status/2125103825899978957). The fourth is the tutorial on dev.to by @borodedamie, [26 Nov 2026](https://dev.to/borodedamie/a-github-bot-that-buys-what-your-ai-coding-assistant-doesnt-know-about-your-dependencies-3jd7). The fifth is a [LinkedIn post](https://www.linkedin.com/feed/update/urn:li:share:7532000023237181440) by a team member on 27 Nov 2026, linking the tutorial. The tutorial was also shared in the project thread on the [Telegraph Discord](https://discord.com/channels/1438396125609463881/1571023578001055754) |
| Technical tutorial and independent reproduction evidence | tutorial: [docs/TUTORIAL.md](docs/TUTORIAL.md) (wallet, escrow deposit, install, first run), published on dev.to on 26 Nov 2026 as [A GitHub bot that buys what your AI coding assistant doesn't know about your dependencies](https://dev.to/borodedamie/a-github-bot-that-buys-what-your-ai-coding-assistant-doesnt-know-about-your-dependencies-3jd7), with a terminal route and a browser route (MetaMask and Remix) tested end to end that day. Independent reproduction: done. On 27–28 Nov 2026 an outside developer funded their own wallet and escrow, installed the Action on their own repository ([`shadrxcc/lifelineai`](https://github.com/shadrxcc/lifelineai)), ran it themselves and merged 12 of its paid PRs ([footnote ⁷](#evidence-index-every-repository-running-the-bot)). Earlier, on 25 Nov 2026, another outside developer did the same on their fork ([`telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests`](https://github.com/telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests)) up to one paid purchase, whose answer was unusable ([footnote ⁵](#evidence-index-every-repository-running-the-bot)) |

### Commercial summary

**Who is the user or buyer, and how often do they have this problem?**
Teams maintaining JavaScript/TypeScript (npm, pnpm, Yarn, Bun) or Python apps who use an AI
coding assistant. Their dependencies release new versions every week, and some of those
releases come after the assistant's training cutoff, so it can't know what changed. On our test
repos, with a 1 Jan 2026 cutoff, the bot found 5 and 6 such dependencies in two small repos. The
buyer is the maintainer who installs the Action and funds a small wallet.

**What does the app improve over today's options?**
Dependabot and Renovate bump versions but don't say what will break. An AI assistant guesses
about releases after its cutoff. Reading release notes by hand is slow. Our Action buys a sourced
change list for exactly the installed → target version pair (breaking changes, deprecations and
security fixes, each with a quote and a link), then shows where the repo uses the changed APIs.
It costs about 0.02 USDC per upgrade, recorded per PR. Upgrades released before the cutoff get a
PR without any purchase.

**What works today, with proof of Telegraph use, spending, and latency?**
A GitHub Action that pays Telegraph miners with x402 on Ethereum Sepolia (testnet) and records
every stage on a public ledger branch in the installer's repo. In the event window, as of 28 Nov
2026 14:36 UTC, plus one team repository added on 30 Nov (the [evidence index](#evidence-index-every-repository-running-the-bot) below): 171
purchases, 3.16 USDC, across 17 repos, and 34 paid PRs merged into default branches. In the team's
repos 2 were merged (`lemind/onewallet-radar` #12 and `borodedamie/code-generator` #1, 21 Nov), so
cost per merged PR is 0.96 USDC (1.92 USDC ÷ 2). Outside developers merged the other 32 (19 on
22 Nov, 1 on 27 Nov, 12 on 28 Nov): 0.04 USDC per merged PR (1.24 USDC ÷ 32). The 12 merged on 28 Nov
were paid from the developer's own wallet (0.42 USDC ÷ 12 = 0.035 USDC each); the rest from team wallets. Each
purchase links its receipt and Telegraph signal, plus its on-chain transaction for per-call
payments; see the live dashboard and evidence CSV. Answer time is about 6.4 s median (169
answers, 95th percentile 19.6 s) from recording the paid request to recording the answer, ledger
writes included; the miner's own measured time is 2.1 s median, 9.8 s 95th percentile, for new
questions. Spend controls are in place: a per-call price cap, a monthly budget, and payments that
can't be made twice after a crash. Twelve of the 17 repos are the team's own. The other five belong to
four developers with no connection to the team. Three repos used team testnet wallets (0.81 USDC);
two were paid from the developers' own wallets (0.43 USDC). 145 of the 171
answers came from our own miner 7314, so this is testing, not proven independent demand.

**Why would someone use or pay for it, and what remains before production?**
Cents per upgrade, compared with an engineer's time researching release notes; every cent is
visible per PR, with budget caps. Before production:

- mainnet USDC and mainnet configuration (it's testnet only today);
- the `telegraph:fix` stage, which would buy a patch from a code-generation miner. Its gate failed
  on 22–23 Nov (the only code-writing miner gave one failing patch, then two outages), so PRs
  offer the call-site report instead;
- support for monorepos and workspaces;
- routing to the best-ranked miner by default, rather than our own. Today no other ranked miner is built for package-release questions (the rest describe news, data, research or general questions; the general ones, 302 and 4433, are untested). Every answer bought from a ranked fallback miner so far was unusable, most recently 13 from 7310082 for a Python project on 30 Nov (footnote ⁹), so the Action asks our miner 7314 first and falls back to ranked miners ([check of 28 Nov](docs/telegraph/ranked-miners-2026-11-28.md)). The `telegraph:fix` stage is deferred until after the hackathon for the same reason: CodeWire is still the only code-writing miner;
- independent buyers: two developers have paid from their own wallets so far (22 purchases,
  0.43 USDC), and one of them merged 12 of the resulting PRs on 28 Nov. Those answers still came
  from the team's own miner 7314, so on the seller side it is still related-party.

**How can someone try it, and who maintains it?**
Copy two workflow files into a public repo, add a wallet secret holding Sepolia test USDC,
deposit some of it into Telegraph escrow once, set the cutoff and model variables, and push. The
step-by-step guide is [Install in your repository](#install-in-your-repository-5-minutes), and
the Action is `borodedamie/telegraph-pr-agent@v1`. Results appear at
`https://telegraph-pr-agent.vercel.app/?repo=<owner>/<repo>`. Maintained by the team:
@borodedamie, @lemind and @codexempire.

### Evidence index: every repository running the bot

Each installation keeps its own public ledger on its `ledger` branch, so evidence is spread across repositories. This index lists every installation we know of. Each repository is labelled **team** (owned by a team member, so related-party) or **outside**, and totals are split by that label. Figures cover the event window (1 Nov – 1 Dec 2026), as of 28 Nov 2026 14:36 UTC, plus `borodedamie/content-place-api` (30 Nov). Each purchase's receipt, Telegraph signal and, for per-call `exact` payments, on-chain transaction are linked from that repository's dashboard and its **Download evidence CSV**.

| Repository | Owner | Evidence | Purchases (spend) | Paid PRs: merged / closed / open | Free PRs (merged) | Cost per merged PR |
| --- | --- | --- | --- | --- | --- | --- |
| [`borodedamie/telegraph-pr-agent`](https://github.com/borodedamie/telegraph-pr-agent) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/telegraph-pr-agent) · [ledger](https://raw.githubusercontent.com/borodedamie/telegraph-pr-agent/ledger/ledger.jsonl) | 4 (0.06 USDC) | 0 / 2 / 0 | 0 | N/A |
| [`borodedamie/grpc-tutorial`](https://github.com/borodedamie/grpc-tutorial) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/grpc-tutorial) · [ledger](https://raw.githubusercontent.com/borodedamie/grpc-tutorial/ledger/ledger.jsonl) | 5 (0.10 USDC) | 0 / 4 / 0 | 3 (2) | N/A¹ |
| [`lemind/onewallet-radar`](https://github.com/lemind/onewallet-radar) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=lemind/onewallet-radar) · [ledger](https://raw.githubusercontent.com/lemind/onewallet-radar/ledger/ledger.jsonl) | 9 (0.17 USDC) | 1 / 2 / 2 | 0 | 0.17 USDC (n=1) |
| [`borodedamie/code-generator`](https://github.com/borodedamie/code-generator) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/code-generator) · [ledger](https://raw.githubusercontent.com/borodedamie/code-generator/ledger/ledger.jsonl) | 5 (0.09 USDC) | 1 / 0 / 3 | 0 | 0.09 USDC (n=1) |
| [`borodedamie/telegraph-fix-fixture`](https://github.com/borodedamie/telegraph-fix-fixture) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/telegraph-fix-fixture) · [ledger](https://raw.githubusercontent.com/borodedamie/telegraph-fix-fixture/ledger/ledger.jsonl) | 2 (0.04 USDC) | 0 / 1 / 1 | 0 | N/A |
| [`codexempire/chat_space_app`](https://github.com/codexempire/chat_space_app) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=codexempire/chat_space_app) · [ledger](https://raw.githubusercontent.com/codexempire/chat_space_app/ledger/ledger.jsonl) | 6 (0.11 USDC) | 0 / 0 / 5 | 1 (0) | N/A |
| [`codexempire/chatUp`](https://github.com/codexempire/chatUp) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=codexempire/chatUp) · [ledger](https://raw.githubusercontent.com/codexempire/chatUp/ledger/ledger.jsonl) | 4 (0.08 USDC) | 0 / 0 / 4 | 0 | N/A |
| [`codexempire/flight-check`](https://github.com/codexempire/flight-check) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=codexempire/flight-check) · [ledger](https://raw.githubusercontent.com/codexempire/flight-check/ledger/ledger.jsonl) | 6 (0.12 USDC) | 0 / 0 / 6 | 3 (0) | N/A |
| [`codexempire/web-crawler`](https://github.com/codexempire/web-crawler) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=codexempire/web-crawler) · [ledger](https://raw.githubusercontent.com/codexempire/web-crawler/ledger/ledger.jsonl) | 30 (0.57 USDC) | 0 / 0 / 7 | 11 (0) | N/A |
| [`codexempire/crypto-giant`](https://github.com/codexempire/crypto-giant) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=codexempire/crypto-giant) · [ledger](https://raw.githubusercontent.com/codexempire/crypto-giant/ledger/ledger.jsonl) | 23 (0.43 USDC) | 0 / 0 / 11 | 5 (0) | N/A |
| [`borodedamie/csr-roadmap`](https://github.com/borodedamie/csr-roadmap) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/csr-roadmap) · [ledger](https://raw.githubusercontent.com/borodedamie/csr-roadmap/ledger/ledger.jsonl) | 1 (0.02 USDC)⁶ | 0 / 0 / 1 | 0 | N/A |
| [`borodedamie/content-place-api`](https://github.com/borodedamie/content-place-api) | team | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=borodedamie/content-place-api) · [ledger](https://raw.githubusercontent.com/borodedamie/content-place-api/ledger/ledger.jsonl) | 13 (0.13 USDC)⁹ | 0 / 0 / 0 | 5 (0) | N/A |
| [`linda-ochem/temp`](https://github.com/linda-ochem/temp) | outside | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=linda-ochem/temp) · [ledger](https://raw.githubusercontent.com/linda-ochem/temp/ledger/ledger.jsonl) | 15 (0.30 USDC)² | 6 / 0 / 0 | 0 | 0.05 USDC (n=6) |
| [`shadrxcc/porncrit-fe`](https://github.com/shadrxcc/porncrit-fe) | outside | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=shadrxcc/porncrit-fe) · [ledger](https://raw.githubusercontent.com/shadrxcc/porncrit-fe/ledger/ledger.jsonl) | 22 (0.44 USDC)³ | 13 / 0 / 0 | 5 (5) | 0.03 USDC (n=13) |
| [`telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests`](https://github.com/telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests) | outside | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests) · [ledger](https://raw.githubusercontent.com/telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests/ledger/ledger.jsonl) | 1 (0.01 USDC)⁵ | 0 / 0 / 0 | 0 | N/A |
| [`shadrxcc/lifelineai`](https://github.com/shadrxcc/lifelineai) | outside | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=shadrxcc/lifelineai) · [ledger](https://raw.githubusercontent.com/shadrxcc/lifelineai/ledger/ledger.jsonl) | 21 (0.42 USDC)⁷ | 12 / 3 / 0 | 1 (1) | 0.04 USDC (n=12) |
| [`officialpaul/code-generator`](https://github.com/officialpaul/code-generator) | outside | [dashboard](https://telegraph-pr-agent.vercel.app/?repo=officialpaul/code-generator) · [ledger](https://raw.githubusercontent.com/officialpaul/code-generator/ledger/ledger.jsonl) | 4 (0.07 USDC)⁸ | 1 / 0 / 2 | 0 | 0.07 USDC (n=1) |
| **Team total** | | | **108 (1.92 USDC)** | **2 / 9 / 40** | **28 (2)** | **0.96 USDC (n=2)** |
| **Outside total** | | | **63 (1.24 USDC: 0.81 team-funded⁴, 0.43 own⁵ ⁷)** | **32 / 3 / 2** | **6 (6)** | **0.04 USDC (n=32)⁴** |

¹ grpc-tutorial's PR #3 merged into `test/readable-changes`, a test branch, not the default branch. Its merge row was written before merge accounting checked the branch, so it carries no base reference. It is counted as closed, not merged, and never enters cost per merged PR.

² `linda-ochem/temp` is owned by a developer with no connection to the team (confirmed 23 Nov 2026). They had no Telegraph wallet, so a team member gave them a team testnet wallet; Telegraph's billing records show the payer `0x30A3…305f` (team). Their runs on 20 Nov stopped before payment, before the escrow fallback (#52) reached `@v1`. A run on 22 Nov (from 12:50 UTC) bought 15 answers from miner 7314 (escrow) and opened 6 paid PRs; the owner merged all 6 into the default branch `dev`: PR #1 (`react` 18.2.0 → 19.3.1) at 13:16 UTC and the other five between 17:01 and 17:18 UTC.

³ `shadrxcc/porncrit-fe` is owned by a developer with no connection to the team (confirmed 23 Nov 2026). They had no Telegraph wallet, so a team member gave them a team testnet wallet; Telegraph's billing record for epoch 37 shows the payer `0x85Bb…35C8` (team). One manual run on 22 Nov 2026 (11:24–11:31 UTC) bought 22 answers from miner 7314 (escrow) and opened 13 paid and 5 free PRs. The owner merged all 18 into the default branch `dev` between 13:00 and 13:11 UTC, including major upgrades (`next` 14 → 16, `react` 18 → 19, `tailwindcss` 3 → 4); the repository's Vercel deploy check failed on the sampled PRs #11, #12 and #18. Merged here means merged, not verified to build.

⁴ **How to read the outside figures.** `linda-ochem/temp`, `shadrxcc/porncrit-fe` and `officialpaul/code-generator` belong to independent developers who were invited to try the bot; installing it, running it and merging its PRs were their own actions on their own repositories, so that is outside use. Every purchase they made was paid from a team wallet and bought from the team's miner 7314, so their 41 purchases (0.81 USDC) are **team-funded, related-party spend**, not outside demand or revenue. Of the 32 outside paid merges, 19 (and 5 free ones) happened on 22 Nov between 13:00 and 17:18 UTC, 1 is `officialpaul/code-generator` #1 on 27 Nov, and 12 are `shadrxcc/lifelineai` on 28 Nov, paid from the developer's own wallet (footnote ⁷). Neither 22 Nov repository has run the bot again, but `shadrxcc` returned on a new repository.

⁵ `telegraph-pr-agent-plm-tests/shuttle-gate-pr-tests` is a fork of `polymorphm/shuttle-gate` set up by its author, an outside tester, on 25 Nov 2026. It is the first purchase funded from outside the team: wallet [`0x0405F16BD5b0Ac0091e2959e014332262C379B02`](https://sepolia.etherscan.io/address/0x0405F16BD5b0Ac0091e2959e014332262C379B02), not a team wallet, deposited 0.20 USDC into Telegraph escrow, and Telegraph's ledger shows 0.01 USDC charged. One run (15:23 UTC) bought one answer for the Python package `sshuttle` 1.3.2 → 2.0.0 from miner 780019 (ZK Source-Excerpt QA Candidate, rank 2, chosen by rank; receipt `0xc515ccf1…7047d6`, epoch 55). The answer did not match the expected change-list format, so the bot marked it unusable and opened no PR. The repository was never found automatically because the search looks for the bot's PR branches.

⁶ `borodedamie/csr-roadmap` is a team repository used on 26 Nov 2026 to test the tutorial's browser route end to end: wallet `0xA013…1713` was funded with MetaMask and Remix (MetaMask turned it into a smart account with EIP-7702 delegation code), and the Action then paid with its key from escrow. One purchase from miner 7314 (`our_choice`, related-party): `bootstrap` 5.1.3 → 5.3.9, 0.02 USDC, epoch 61, marked useful; it opened PR #1. Telegraph's ledger for the wallet shows the 0.02 USDC as accepted usage (`unbilled` 20000, `available` 180000 on 26 Nov), so a key whose address has delegation code still pays.

⁷ `shadrxcc/lifelineai` belongs to the same outside developer as `shadrxcc/porncrit-fe`, returning on a second repository on 27–28 Nov 2026, this time with their own wallet: [`0xBBA53fdCA54a53f76c6dEC06CB882600Bb8c32AE`](https://sepolia.etherscan.io/address/0xBBA53fdCA54a53f76c6dEC06CB882600Bb8c32AE), funded from a public Sepolia faucet, which minted its own test USDC and deposited 0.80 USDC into Telegraph escrow in several top-ups; Telegraph's ledger shows 0.42 USDC charged, and Telegraph's signal records show that wallet as the payer of the purchases. All 21 answers came from miner 7314 (`our_choice`, so related-party on the seller side); 4 were "not found". **27 Nov:** a run bought 10 answers and pushed branches, but GitHub refused to open the PRs, most likely because "Allow GitHub Actions to create and approve pull requests" was off; the 11th payment was then refused for lack of balance, and that error hid the PR refusal from the log (fixed in #84). **28 Nov:** the developer re-ran it themselves (every run and merge is by `shadrxcc`); it reused the earlier answers, bought 11 more, and opened PRs. They merged 12 paid PRs and 1 free PR into the default branch `main` between 10:33 and 12:24 UTC and closed 3. They then committed a fix of their own (PR #15, "restore build after automated dependency merges", `package.json` and lockfile), so some merged upgrades needed manual follow-up. Merged here means merged, not verified to build.

⁸ `officialpaul/code-generator` is a fork of `borodedamie/code-generator` by a developer with no connection to the team. They had no Telegraph wallet, so a team member gave them the key of the team test wallet `0xA013…1713` (footnote ⁶); Telegraph's signal records show that payer. One run on 27 Nov 2026 (11:54 UTC) bought 4 answers: 3 from miner 7314 and 1 from ranked miner 780019 (unusable), and opened 3 PRs; the owner merged PR #1 (`express` 4.22.3 → 5.3.0) into the default branch `main` at 12:08 UTC.

⁹ `borodedamie/content-place-api` is a team Python project (Flask, `requirements.txt` pins), run on 30 Nov 2026 (15:25–15:33 UTC). Miner 7314 then answered only npm packages, so every Python purchase went to the ranked fallback miner 7310082 (ZK Structured Source QA): 13 answers at 0.01 USDC each. None was usable: 7 did not contain the change list the bot needs, and 6 were the miner's error reply "model unavailable (timeout)", all charged. The bot opened no paid PR; 5 releases before the cutoff got free PRs with links only. Answers marked unusable are not bought again on later runs. Python dependencies have gone to our miner since #88 (see "Since 2 Dec 2026" below).

**PyPI test purchases (not in the totals above).** On 1 Dec 2026 a team wallet bought two PyPI answers from miner 7314 through Telegraph (escrow, epoch 94, 0.02 USDC each), for the versions pinned in `borodedamie/content-place-api`. They were made with a script (`miner/bench/buy-pypi.mts`), not by the Action, so they have no ledger row:

| Question | Outcome | Receipt | Signal |
| --- | --- | --- | --- |
| urllib3 1.26.16 → 2.8.0 | found: 51 breaking, 21 deprecations, 18 security fixes; coverage partial (8 of 26 releases) | `0x10404234c48d47126541f90652907d0bc84f83ce8a85265e4aac0686b0e06bae` | `0x971cce35c1c7647fee34cd397b383d87ef14088d6e33155db67d094c4f874b96` |
| Werkzeug 2.3.6 → 3.1.9 | found: 3 breaking, 1 deprecation, 8 security fixes; coverage partial (1 of 19 releases) | `0x0c3cf4ba87cc218cca6d8776f8cb4c380f94ed0ae23ed70a669e7ed00752bc35` | `0x827391da4f6e89a37e91c8fbd21d86f9c9921351482edddebb81b4b1084848b6` |

An earlier attempt of the same script broke on a local proxy error mid-reply; it may have been charged a further 0.02 USDC without a receipt.

**Since 2 Dec 2026 (not in the totals above, which end on 1 Dec).**

- **Telegraph renumbered every miner.** Ours, `package-release-intel`, went from id 7314 to **5083**, and 7314 no longer exists ([snapshot](docs/telegraph/miners-renumbered-2026-12-03.md)). Until the fix, every run skipped our miner and paid ranked fallbacks. From `v1.4.0` (#88) the Action finds our miner by slug and URL on each run and treats `7314` (the default in every workflow file) as "our miner", so installations need no change.
- **Python dependencies now go to our miner** (#88, using the PyPI support added to the miner in #87). Live check on `borodedamie/telegraph-fix-fixture`, Python-only test branch `test/pypi-7314`, team wallet:
  - Before the fix (14:51 UTC): two questions went to fallback miner 5028 at 0.01 USDC each, both unusable.
  - After it (15:06 UTC): both went to our miner 5083 at 0.02 USDC each, both useful. They opened [#3](https://github.com/borodedamie/telegraph-fix-fixture/pull/3) (`werkzeug` 2.3.6 → 3.1.9: 3 breaking changes, 1 deprecation, 8 security fixes) and [#4](https://github.com/borodedamie/telegraph-fix-fixture/pull/4) (`urllib3` 1.26.20 → 2.8.0: 50 breaking changes).

How the list is kept: every hour until 1 Dec, the **Find installs of the Action** workflow (`.github/workflows/find-installs.yml`) runs `scripts/find-installs.mjs`. Its main source is a GitHub PR search for the bot's branch prefix `fix/telegraph-dependency-`, which finds every repository where the bot has opened a PR, usually within minutes; code search and the repository's dependents page are extra sources. It publishes the list as `installs.json` on this repository's `ledger` branch. The dashboard's default view lists a repository found that way under "Found automatically, not verified", with a link to its own view, and leaves it out of every total: anyone can create a branch with that prefix and a ledger with made-up rows. It joins the totals and this index only after a team member checks it and adds it to the known list (`KNOWN_INSTALLS` in `web/src/accounting.js`). Each new repository, team or outside, is also reported on the issue "Installs of the Action". An installation whose runs never reached a PR can still be missing; it can open an issue to be added.

If you try the Action, open an issue with what you ran, the signal hash and whether the answer was useful. That is the kind of independent test the project needs.

## Disclosure

- The same team controls the agent and the package-release miner (payout wallet `0x74f2840C8A564F791f50aD76c38EF078258588dC`). Any agent purchase from that miner is related-party testing, not independent demand, adoption or third-party validation.
- Cutoff provenance on old rows (note added 19 Nov 2026): the Action purchases of 8 and 11 Nov 2026 record `MODEL_PROVIDER=telegraph` and `MODEL_ID=7314`. Those values named the miner, not a coding model; the cutoff (2026-01-01, team-assumed) belongs to the installer's coding model. The rows are left as written. From 19 Nov 2026 (#46) the Action rejects Telegraph or a miner id in these fields.
- Buyer wallets (team-controlled): [`0x85Bb8c5Db7505a348af0C2aC03819827d4e435C8`](https://sepolia.etherscan.io/address/0x85Bb8c5Db7505a348af0C2aC03819827d4e435C8) paid on 3, 4 and 11 Nov 2026, and [`0x30A33F953a9bCc9Aff927caC815984ab2Eab305f`](https://sepolia.etherscan.io/address/0x30A33F953a9bCc9Aff927caC815984ab2Eab305f) paid on 8 Nov 2026, and [`0xA013Dd38d242E24751066846D41059d260fb1713`](https://sepolia.etherscan.io/address/0xA013Dd38d242E24751066846D41059d260fb1713) paid on 26 Nov 2026 (the tutorial's browser-route test wallet, see footnote ⁶). Payments go to Telegraph's payment contract [`0x3624EB012B5E998BB57B6bE6C9Cfc9c4bc5eb99b`](https://sepolia.etherscan.io/address/0x3624EB012B5E998BB57B6bE6C9Cfc9c4bc5eb99b), not directly to a miner. On 22 Nov 2026 the same two wallets also paid for two invited outside developers who had no Telegraph wallet (`0x85Bb…` for `shadrxcc/porncrit-fe`, `0x30A3…` for `linda-ochem/temp`), so those purchases are team-funded too. On 27 Nov 2026 `0xA013…` paid the same way for `officialpaul/code-generator`. Purchases from miner 7314 by these wallets are related-party. Keys are never published.
- Code written before 1 Nov 2026: the CLI vertical slice (commit `9faf16a` and earlier; removed on 11 Nov 2026). Work added during the event will be summarised here.
- Event window: purchases, transactions, usage, demos and adoption evidence claimed for Season II fall between 1 Nov and 1 Dec 2026. Package release notes and registry records keep their original dates, including dates before the event.
- Reused open source, with licences read from each package on 19 Nov 2026. Runtime: `@x402/fetch`, `@x402/evm`, `@renovatebot/pep440` (Apache-2.0); `@actions/core`, `viem`, `zod`, `jsonc-parser`, `@upstash/redis` (MIT); `@yarnpkg/parsers` (BSD-2-Clause); `semver` (ISC). Development only: `typescript`, `@vercel/node` (Apache-2.0); `vitest`, `vite`, `esbuild`, `tsx`, `@types/node`, `@types/semver` (MIT).
- Pre-event integration test: on 28 Oct 2026 the since-removed CLI prototype paid 0.01 testnet USDC to Crossref QA and recorded the tx, receipt and signal hashes. The answer was unrelated to the package. It shows the payment flow was exercised and is not event-period evidence.

## Limitations

- Package-release answer quality has not been demonstrated by existing providers.
- The team's package-release miner is registered and scored, but the intent's test questions are mostly general, so its rank moves with the pool (6 of 17 on 9 Nov, 11 of 17 on 8 Nov).
- The `telegraph:fix` label stage is not built: its gate failed on 22–23 Nov ([run 1](docs/telegraph/codegen-gate-2026-11-22/README.md), [run 2](docs/telegraph/codegen-gate-2026-11-23/README.md)). PRs offer the call-site report as migration guidance. The design for after the hackathon, buying patches from Telegraph's top-ranked code miner and pushing only when the repository's tests pass, is [ADR 0002](docs/adr/0002-fix-stage-ranked-routing.md) (proposed, deferred). The Action, PRs and merge accounting exist.
- `CODE_GENERATION`, `CODE_PATCH_VERIFY` and `REGRESSION_VERIFY` are conditional on providers passing quality tests.
- Public repositories only. Testnet only; no revenue or adoption claim.
- Repository support is narrow (see **Works with** at the top). Next step: when the lockfile can't
  be regenerated (workspaces, `github:`/`file:` dependencies, overrides), still deliver the paid
  report, in the run summary or an issue, instead of skipping the whole repository. Not built:
  it would pay for upgrades the bot can't verify install.
- Payments need the installer's wallet key as a repository secret (a dedicated, low-balance
  testnet wallet). Next step, from an outside tester's feedback (25 Nov): keyless payments. The
  installer approves or deposits once, a signer on the team's side pays Telegraph, and the Action
  proves which repository it runs in with GitHub's OIDC token instead of holding a key. The
  catch: the team would then hold users' balances and pay gas (custodial). Not built.

## Development

Specification (source of truth): [docs/SPEC.md](docs/SPEC.md). Milestones:
[docs/HACKATHON-PLAN.md](docs/HACKATHON-PLAN.md). Who does what: [docs/TEAM.md](docs/TEAM.md).
How the Action works in detail: [docs/ACTION.md](docs/ACTION.md). Live QA intent contract:
[docs/telegraph/qa-intent-contract-2026-11-02.md](docs/telegraph/qa-intent-contract-2026-11-02.md).

```
bot/                TypeScript, Node 22.20+, vitest
  src/config.ts       model provenance validation
  src/trigger.ts      post-cutoff release-date checks against the npm registry
  src/x402.ts         Telegraph client: provider list, x402 payment, receipt capture
  src/ledger.ts       ledger.jsonl on the `ledger` branch: attempts, purchases, PR outcomes
  src/action.ts       the GitHub Action entry point (with scan, purchase, PR and ledger modules)
  dist/index.cjs      the packaged Action that runners execute (CommonJS)
  test/               unit tests; no network, no payments
web/                static dashboard (Vite); reads ledger.jsonl from GitHub raw
.github/workflows/  dependency updates, merge accounting, attempt reconciliation, tests
docs/               plan, specification, team split, ADRs
CONTEXT.md          glossary used during design; reviewers can skip it
```

Offline checks (no network, no payment), from the repository root:

```bash
npm ci --prefix bot --ignore-scripts
npm test --prefix bot
npm install --prefix web --ignore-scripts
npm test --prefix web
npm run dev --prefix web    # dashboard; add ?repo=owner/name for another public repository
```

After editing bot source (or `miner/src`, which the Action bundles), run
`npm run build --prefix bot` and commit the updated `bot/dist/index.cjs`; CI fails when the
committed bundle differs from a fresh build.
