# Marketplace PM system

A lightweight product-management system for a three-sided marketplace (providers, consumers, arbitrators), built on GitHub Issues + Projects with a small intake agent.

| Stage | Status |
|---|---|
| 1. Intake (email + GitHub form → Triage, duplicate flags, confirmations) | built: see [docs/intake.md](docs/intake.md) |
| 2. Board (stages, WIP limits, triage fields, rules, views) | built: see [docs/board.md](docs/board.md) |
| 3. Roadmap (quarters → initiatives → features) | built: see [docs/roadmap.md](docs/roadmap.md) |
| 4. Reports (daily counts, weekly latency, weekly releases) | not started |
| 5. Ideation-log import | not started |

## Layout

```
board/config.json    stages, WIP limits, people/roles (edit to change limits)
lib/                 shared: field/label names, board rules, GitHub + Projects clients
worker/              Cloudflare Worker: intake email + org webhook (board rules, transition log)
intake/triage-bot/   GitHub Action: structures every new issue, flags duplicates
.github/             issue form + workflow
scripts/             one-off setup scripts
test/                node:test suite (npm test)
```
