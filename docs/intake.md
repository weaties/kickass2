# Stage 1: Intake

## How it works

```
email ──► Cloudflare Email Worker ──► GitHub issue (label: triage, via:email) ──► "thanks, we've got it" reply
                                              │
GitHub issue form / agent `gh issue create` ──┤
                                              ▼
                              GitHub Action "Intake agent" (on issue opened)
                              • one Claude call: title, plain-language description,
                                side, type, likely duplicates among open issues
                              • adds labels: side:*, type:*, possible-duplicate
                              • email items: rewrites title/body, keeps original text
                              • posts one comment: acknowledgment + duplicate flags
                                + suggested merge. It never closes or merges.
```

- **Allowlist:** only registered addresses can submit by email. Other senders are rejected at the SMTP level and nothing is created. Submitter email addresses stay in a Worker secret, and issues show only display names.
- **Submitter's choice wins:** if a form submitter picked side/type, the agent keeps it and notes any disagreement for the COO/TPM.
- **Failure mode:** if the agent errors or declines, the issue still lands in Triage with `needs-manual-intake` and the submitter is still acknowledged.
- **Replies:** confirmations carry `[#n]` in the subject. Replying adds the text as a comment on that item instead of creating a new one.
- **Agents filing items:** `gh issue create --title "..." --body "..." --label triage,type:tech-debt,side:platform`. The intake agent fills in the rest and checks for duplicates.

## Fields at intake

| Field | Where it lives |
|---|---|
| title | issue title |
| description | issue body (email items: rewritten in plain language, original kept in a collapsed section) |
| side | label `side:provider` / `side:consumer` / `side:arbitrator` / `side:platform` |
| type | label `type:feature` / `type:bug` / `type:tech-debt` / `type:idea` |
| submitter | email: display name from allowlist; form: "Submitter" field or the issue author |

Triage fields (product area, size, draft priority, initiative) arrive with the board in stage 2.

## Setup (one time)

**You need:** a domain whose DNS is on Cloudflare, an Anthropic API key, and admin on the tracker repo.

1. **Labels:** `GITHUB_TOKEN=<token with repo admin> TRACKER_REPO=owner/repo npm run setup-labels`
2. **Action secret:** repo Settings → Secrets and variables → Actions → add `ANTHROPIC_API_KEY`.
   Optional repo variable `INTAKE_MODEL` (default `claude-opus-5-5`).
3. **GitHub token for the Worker:** the bot account's fine-grained PAT (see [board setup](board.md#setup-one-time-after-moving-the-repo-into-the-org)). Issues created with a PAT trigger the intake Action.
4. **Worker:**
   ```sh
   cd worker
   # edit wrangler.toml: TRACKER_REPO, INTAKE_ADDRESS (e.g. ideas@yourdomain.com)
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put ALLOWLIST     # {"po@x.com":"Pat (PO)","coo@x.com":"Sam (COO)","dev@x.com":"Dev"}
   npx wrangler deploy
   ```
5. **Email routing:** Cloudflare dashboard → your domain → Email → Email Routing → enable, then add a custom address (`ideas@yourdomain.com`) with action **Send to a Worker** → `pm-intake`.
6. **Smoke test:** email the address from an allowlisted account. You should get a reply within seconds, see an issue in Triage, and see the agent's comment within about a minute.

To add a submitter later, re-run `wrangler secret put ALLOWLIST` with the updated JSON.

## Running cost

Cloudflare Workers and Email Routing: free tier. GitHub Actions: about 30 seconds per new issue. Claude: one call per item. The input grows with the number of open issues (each listed as title plus about 400 characters), so expect a few cents per item at a few hundred open issues.

## Tests

`npm test` runs unit tests for the email helpers, form parsing, output validation and the end-to-end issue flow, with GitHub and Claude faked.
