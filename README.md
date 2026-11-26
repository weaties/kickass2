# Marketplace PM system

A lightweight product-management system for a three-sided marketplace (providers, consumers, arbitrators), built on GitHub Issues + Projects with a small intake agent.

| Stage | Status |
|---|---|
| 1. Intake (email + GitHub form → Triage, duplicate flags, confirmations) | built: see [docs/intake.md](docs/intake.md) |
| 2. Board (stages, WIP limits, triage fields, views) | not started |
| 3. Roadmap (quarters → initiatives → features) | not started |
| 4. Reports (daily counts, weekly latency, weekly releases) | not started |
| 5. Ideation-log import | not started |

## Layout

```
intake/shared/       field values and label names (single source of truth)
intake/worker/       Cloudflare Email Worker: email -> issue -> confirmation reply
intake/triage-bot/   GitHub Action: structures every new issue, flags duplicates
.github/             issue form + workflow
scripts/             one-off setup scripts
test/                node:test suite (npm test)
```
