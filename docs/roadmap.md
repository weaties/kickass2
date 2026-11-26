# Stage 3: Roadmap

Owned by the COO/TPM. It covers three quarters ahead: **2027 Q1–Q3** (`roadmap.quarters` in `board/config.json`).

## Model

```
Quarter (Project field on the initiative)
 └─ Initiative: issue labelled `initiative`, created from the "Roadmap initiative" form
     └─ Features: its sub-issues (normal board items)
```

- **Done = Production.** When the PO moves a feature to Production, it's closed as completed, so GitHub's sub-issue progress bar on the initiative is the share of features in production. Features closed as not planned or duplicate don't count toward the total.
- **Every backlog item** is either a sub-issue of an initiative or labelled `initiative:none`. This is checked when an item leaves Triage and again at Ready.
- **Initiatives** sit on the Project (for their Quarter) but have no board stage, and the intake agent ignores them.
- **Owner checks:** Quarter changes by anyone but the COO/TPM are flagged to the COO/TPM.

## Where to see it

1. **Roadmap issue** (for the PO and everyone else). The Worker regenerates it every hour. It lists each quarter → initiatives → features with stage, size and a progress bar, and flags:
   - initiatives with fewer than 2 features
   - initiatives with no quarter
   - initiatives outside the three-quarter window
   - backlog items with no initiative decision

   It's created automatically on the first run. **Pin it**, and set `roadmap.issueNumber` in `board/config.json`.
2. **Project view "Roadmap"** (for the COO/TPM to edit; create by hand): Table, filter `label:initiative`, group by **Quarter**, fields Title, **Sub-issues progress**, Area. Expanding an initiative's sub-issues shows its features.

## COO/TPM how-to

| Task | How |
|---|---|
| New initiative | New issue → "Roadmap initiative" form → set **Quarter** on the Project |
| Add a feature to it | On the initiative: **Add sub-issue** (pick an existing item or create one) |
| Move an initiative to another quarter | change its Quarter field |
| Add the next quarter as time passes | Project → Settings → Quarter → add option (e.g. `2027 Q4`); update `roadmap.quarters` in the config |
| Retire an initiative | close it as not planned. Its features stay on the board; re-parent them or mark them `initiative:none` |

## Setup (after stage 2 setup)

1. `npm run setup-project` again: it adds the Quarter field (existing fields are left alone).
2. `npm run setup-labels` again: it adds the `initiative` and `roadmap` labels.
3. Redeploy the Worker (`cd worker && npx wrangler deploy`). This turns on the hourly cron.
4. Create the "Roadmap" view, then pin the roadmap issue once it appears.
