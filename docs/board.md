# Stage 2: Board

The board is a GitHub Project owned by your organization. The Worker that handles intake email also receives the org webhook and applies the board rules.

## Stages and who moves what

| Stage | WIP | Moved in by | Rule enforced |
|---|---|---|---|
| Triage | | automatic on new issue | |
| Backlog | | COO/TPM (accept from Triage); drag to rank | Area, Size, Priority and an initiative decision required to leave Triage. Ranking changes by anyone but the COO/TPM are flagged to them |
| Ready | | COO/TPM | **Definition of Ready** checked; if it fails, the item goes back with the gaps listed |
| In Progress | 5 | agent, via `npm run board -- start <n>` | refuses if Code Review or In Progress is full |
| Automated Testing | | automatic: non-draft PR with `Item: #n` opened | |
| Code Review | **3** | automatic: CI green | **when full, agents start no new work** |
| Staging | 3 | automatic: PR merged | |
| PO Acceptance | 3 | PO, when they start clicking through on staging | |
| Production | | **PO only** ("ready to go") | anyone else's move is reverted. The PO's move closes the issue as completed (= done for roadmap progress); moving it back out reopens it |

- **Backward moves** are allowed. The item gets the `sent-back` label. If the mover hasn't commented in the last 30 minutes, it also gets `needs-backward-note` and a request for the note, and the next human comment clears it. `sent-back` clears when the item moves forward again.
- **WIP limits** live in `board/config.json`. Edit the numbers there and commit; the Worker and the agent command line pick them up within a minute. GitHub's column limits on the board view are only visual, so mirror them there by hand.
- **Every stage change** is logged with time and actor, and stamps the item's **Stage since** date. This log feeds the reports in stage 4.
- **Declined or merged items** (closed as not planned or duplicate) are archived off the board automatically.
- **Automation moves are never policed.** They are made by the bot account listed under `people.bots`.

### Definition of Ready (Backlog → Ready)
Area, Size, Priority and Capacity set · **Signoff = Agreed** (Product capacity only; Engineering-capacity items are ranked by the developer without PO approval) · sub-issue of an initiative, or labelled `initiative:none` · an "Acceptance criteria" section in the description · no open `needs-info` question.

### Definition of Done per stage
| Leaving | Done when |
|---|---|
| Automated Testing | CI green (automatic) |
| Code Review | developer approves and merges (automatic on merge) |
| Staging | deployed to staging and smoke check passes (developer confirms in a comment) |
| PO Acceptance | PO clicks through the acceptance criteria and moves the card to Production |
| Production | deployed. If `promotion.dispatchRepo` is set, the PO's move sends a `promote-to-production` event your deploy workflow can listen for |

## Fields

| Field | Values | Set by |
|---|---|---|
| Status | the 9 stages | board |
| Area | Provider, Consumer, Arbitrator, Platform: Payments, Platform: Accounts (editable) | COO/TPM in triage |
| Size | S / M / L: review effort and product risk, not just build time | COO/TPM with developer input |
| Priority | P1 / P2 / P3 | COO/TPM drafts |
| Signoff | Pending / Agreed | Agreed after the weekly COO/TPM and PO review |
| Capacity | Product / Engineering (the reserved 20%, set in `engineeringCapacityShare`) | COO/TPM or developer |
| Stage since | date | automatic |
| Initiative | the item's parent issue (see [roadmap](roadmap.md)), or the `initiative:none` label | COO/TPM |
| Quarter | 2027 Q1 / Q2 / Q3 (initiatives only) | COO/TPM |

**Editing Areas:** Project → Settings → Area. Add or rename options there; renames apply to all items. **To merge two areas,** filter the table by the old area, select all, set the new area, then delete the old option.

## Triage outcomes (COO/TPM)

| Outcome | How |
|---|---|
| Accept | set Area, Size, Priority, Capacity, initiative, then drag into Backlog at its rank |
| Merge | carry anything useful into the kept item, then issue menu → **Close as duplicate** of it |
| Ask the submitter | comment with the question, then add `needs-info`. Email submitters get the question by email and their reply appears as a comment; GitHub submitters are notified by GitHub. Mention the PO by @name if the question is for them |
| Decline | comment with the reason, then **Close as not planned** |

## Views (create by hand: the API can't create views)

Create each view as a new tab in the Project, type the filter, and set the visible fields and sort.

| View | Layout | Filter | Show / sort |
|---|---|---|---|
| **Board** (COO/TPM) | Board, columns = Status | `-label:initiative` | Size, Area, Priority, Capacity, Stage since, Labels; set column limits 5/3/3/3 |
| **Triage** (COO/TPM) | Table | `is:open status:Triage` | Labels (`possible-duplicate`, side, type), Area, Size, Priority, Capacity, Parent issue |
| **Flow** (COO/TPM) | Table, group by Status | `-label:initiative -status:Triage,Backlog,Production` | Stage since (sort ascending = longest-waiting first), Size, Assignees. Insights → "Status over time" chart for throughput |
| **PO: Upcoming** | Table | `is:open status:Backlog,Ready` | Title, Size, Area, Capacity, Parent issue only (hide labels, PRs, assignees). Manual sort = ranking |
| **PO: Priorities to agree** | Table | `is:open capacity:Product signoff:Pending -status:Triage` | Title, Size, Priority, Area: the weekly ranking-review agenda |
| **PO: To accept** | Board | `is:open status:Staging,"PO Acceptance"` | Title, Size, Stage since |
| **Dev: Queues** | Board | `is:open status:Ready,"Code Review"` | Size, Capacity, Stage since, Linked pull requests |
| **Dev: Sent back** | Table | `is:open label:sent-back` | Status, Stage since, Labels |

In the Project's **Workflows** settings, turn off the built-in "Item closed", "Pull request merged" and "Item added to project" workflows. They target the default Todo/Done options, and the Worker now owns those moves.

## For agents

```sh
npm run board -- can-start          # exit 1 if Code Review (or In Progress) is full: do not start
npm run board -- start 123          # moves #123 Ready -> In Progress (refuses if WIP is full or it isn't Ready)
# In the PR description, include the line:  Item: #123
gh issue create --repo ORG/TRACKER --title "..." --body "..." --label triage,type:tech-debt,side:platform   # file tech debt
```

## Setup (one time, after moving the repo into the org)

1. **Bot account.** Create a dedicated GitHub machine user (e.g. `yourorg-pm-bot`), add it to the org, and put its login in `people.bots`. The Worker must not act as a person, or its moves would be checked like human moves.
2. **Config.** Fill in `board/config.json`: `trackerRepo`, `project.owner`, and the GitHub logins of the PO, COO/TPM and developer.
3. **Token for the bot** (fine-grained PAT, resource owner = the org):
   - **Repositories:** the tracker repo and the code repos.
   - **Repository permissions:** Issues read/write, Contents read, Pull requests read, Commit statuses read, Checks read. Add Contents read/write on `dispatchRepo` if you use it.
   - **Organization permissions:** Projects read/write.
4. **Project:** `GITHUB_TOKEN=<bot token> npm run setup-project -- --create`, then put the printed number into `project.number` and commit.
5. **Labels:** `GITHUB_TOKEN=<token> TRACKER_REPO=org/repo npm run setup-labels` adds the board labels.
6. **Database and mail** (from `worker/`):
   ```sh
   npx wrangler d1 create pm                        # paste the id into wrangler.toml
   npx wrangler d1 execute pm --remote --file schema.sql
   npx wrangler secret put WEBHOOK_SECRET           # any long random string
   npx wrangler secret put GITHUB_TOKEN             # the bot token from step 3
   npx wrangler deploy
   ```
   In Cloudflare Email Routing → Destination addresses, add and verify each allowlisted person's address so the Worker can email them questions.
7. **Org webhook:** Org Settings → Webhooks → Add webhook.
   - Payload URL: `https://pm-intake.<your-subdomain>.workers.dev/github/webhook`
   - Content type: `application/json`
   - Secret: the `WEBHOOK_SECRET` value
   - Events: **Issues, Issue comments, Projects v2 items, Pull requests, Check suites**
8. Create the views (above) and turn off the built-in workflows.
9. **Smoke test:**
   - Open an issue: it appears in Triage.
   - Drag an incomplete item to Ready: it comes back with a list of gaps.
   - Move an item from Code Review back to In Progress: it gets `sent-back` and a note request.
