import { test } from "node:test";
import assert from "node:assert/strict";
import { handleEvent } from "../worker/webhooks.js";
import { makeMemoryStore } from "../worker/store.js";
import { parseAllowlist, buildIssue } from "../worker/email.js";
import { config } from "./helpers.js";

const NOW = new Date("2026-11-26T12:00:00Z");

function setup({ item = {}, counts = {}, comments = [], prs = {} } = {}) {
  const base = {
    itemId: "ITEM1", number: 7, title: "Chip lookup", repo: "org/tracker", status: "Backlog", labels: [],
    hasParent: true, body: "### Acceptance criteria\n- x",
    fields: { Area: "Provider", Size: "S", Priority: "P1", Capacity: "Product", Signoff: "Agreed" },
  };
  const theItem = { ...base, ...item };
  const calls = { status: [], dates: [], comments: [], labels: [], removed: [], rest: [], added: [], mail: [], updates: [], archived: [] };
  const gh = {
    comment: async (n, b) => calls.comments.push([n, b]),
    addLabels: async (n, l) => calls.labels.push([n, ...l]),
    removeLabel: async (n, l) => calls.removed.push([n, l]),
    listComments: async () => comments,
    rest: async (...a) => calls.rest.push(a),
    updateIssue: async (n, f) => calls.updates.push([n, f]),
  };
  const project = {
    load: async () => ({ projectId: "PROJ" }),
    getItem: async () => theItem,
    findItemByIssue: async (_r, n) => (n === theItem.number ? theItem : null),
    setSingleSelect: async (id, f, v) => calls.status.push([id, f, v]),
    setDate: async (id, f, d) => calls.dates.push([id, f, d]),
    addIssue: async (nodeId) => { calls.added.push(nodeId); return "NEWITEM"; },
    countByStatus: async () => counts,
    archiveItem: async (id) => calls.archived.push(id),
    prChecksState: async (_r, n) => prs[n] ?? { state: null, body: "" },
  };
  const store = makeMemoryStore();
  const deps = {
    config, gh, project, store, now: () => NOW, log: () => {},
    allowlist: parseAllowlist('{"pat@x.com":"Pat (PO)"}'),
    mailer: { send: async (m) => calls.mail.push(m) },
  };
  return { deps, calls, store, item: theItem };
}

const statusEvent = (from, to, actor = "sam") => ({
  action: "edited",
  projects_v2_item: { node_id: "ITEM1", project_node_id: "PROJ" },
  changes: { field_value: { field_name: "Status", from: from ? { name: from } : null, to: { name: to } } },
  sender: { login: actor },
});

test("new tracker issue is added to the board in Triage", async () => {
  const { deps, calls } = setup();
  await handleEvent("issues", { action: "opened", repository: { full_name: "org/tracker" }, issue: { number: 9, node_id: "ISSUE9" } }, deps);
  assert.deepEqual(calls.added, ["ISSUE9"]);
  assert.deepEqual(calls.status, [["NEWITEM", "Status", "Triage"]]);
});

test("issues in other repos are ignored", async () => {
  const { deps, calls } = setup();
  const r = await handleEvent("issues", { action: "opened", repository: { full_name: "org/code" }, issue: {} }, deps);
  assert.match(r, /ignored/);
  assert.equal(calls.added.length, 0);
});

test("every status change is logged and stamps Stage since", async () => {
  const { deps, calls, store } = setup();
  await handleEvent("projects_v2_item", statusEvent("Triage", "Backlog"), deps);
  assert.deepEqual(store.rows[0], { item_id: "ITEM1", issue_number: 7, title: "Chip lookup", from_status: "Triage", to_status: "Backlog", actor: "sam", at: NOW.toISOString() });
  assert.deepEqual(calls.dates, [["ITEM1", "Stage since", "2026-11-26"]]);
});

test("missing 'from' falls back to the last logged status", async () => {
  const { deps, store } = setup();
  await store.logTransition({ itemId: "ITEM1", to: "Backlog", at: "x" });
  const ev = statusEvent(null, "Ready");
  await handleEvent("projects_v2_item", ev, deps);
  assert.equal(store.rows.at(-1).from_status, "Backlog");
});

test("other projects and other fields are ignored", async () => {
  const { deps, store } = setup();
  const other = statusEvent("Triage", "Backlog");
  other.projects_v2_item.project_node_id = "OTHER";
  assert.match(await handleEvent("projects_v2_item", other, deps), /other project/);
  const date = statusEvent("Triage", "Backlog");
  date.changes.field_value.field_name = "Stage since";
  assert.equal(await handleEvent("projects_v2_item", date, deps), "ignored");
  assert.equal(store.rows.length, 0);
});

test("Definition of Ready: incomplete item is moved back with the gaps listed", async () => {
  const { deps, calls } = setup({ item: { fields: { Area: "Provider" }, hasParent: false } });
  const r = await handleEvent("projects_v2_item", statusEvent("Backlog", "Ready"), deps);
  assert.match(r, /reverted \(not ready\)/);
  assert.deepEqual(calls.status, [["ITEM1", "Status", "Backlog"]]);
  assert.match(calls.comments[0][1], /isn't ready yet[\s\S]*Size[\s\S]*initiative/);
});

test("Definition of Ready: complete item stays in Ready", async () => {
  const { deps, calls } = setup();
  await handleEvent("projects_v2_item", statusEvent("Backlog", "Ready"), deps);
  assert.equal(calls.status.length, 0);
  assert.equal(calls.comments.length, 0);
});

test("only the PO can move to Production", async () => {
  const dev = setup({ item: { status: "PO Acceptance" } });
  await handleEvent("projects_v2_item", statusEvent("PO Acceptance", "Production", "dev"), dev.deps);
  assert.deepEqual(dev.calls.status, [["ITEM1", "Status", "PO Acceptance"]]);
  assert.match(dev.calls.comments[0][1], /only the PO/);

  const po = setup({ item: { status: "PO Acceptance" } });
  await handleEvent("projects_v2_item", statusEvent("PO Acceptance", "Production", "pat"), po.deps);
  assert.equal(po.calls.status.length, 0);
  assert.match(po.calls.comments[0][1], /Accepted by @pat/);
});

test("PO approval sends a promotion dispatch when configured", async () => {
  const s = setup();
  s.deps.config = { ...config, promotion: { dispatchRepo: "org/code" } };
  await handleEvent("projects_v2_item", statusEvent("PO Acceptance", "Production", "pat"), s.deps);
  assert.equal(s.calls.rest[0][1], "/repos/org/code/dispatches");
  assert.equal(s.calls.rest[0][2].event_type, "promote-to-production");
});

test("backward move without a note: sent-back + needs-backward-note + request", async () => {
  const { deps, calls } = setup();
  await handleEvent("projects_v2_item", statusEvent("Code Review", "In Progress", "dev"), deps);
  assert.deepEqual(calls.labels, [[7, "sent-back"], [7, "needs-backward-note"]]);
  assert.match(calls.comments[0][1], /moved this back from \*\*Code Review\*\* to \*\*In Progress\*\*/);
});

test("backward move with a recent note: only sent-back", async () => {
  const comments = [{ user: { login: "dev" }, created_at: "2026-11-26T11:50:00Z", body: "Fails on empty list" }];
  const { deps, calls } = setup({ comments });
  await handleEvent("projects_v2_item", statusEvent("Code Review", "In Progress", "dev"), deps);
  assert.deepEqual(calls.labels, [[7, "sent-back"]]);
  assert.equal(calls.comments.length, 0);
});

test("bot moves are logged but not policed", async () => {
  const { deps, calls, store } = setup({ item: { fields: {} } });
  await handleEvent("projects_v2_item", statusEvent("Code Review", "Backlog", "pm-bot"), deps);
  await handleEvent("projects_v2_item", statusEvent("Backlog", "Ready", "pm-bot"), deps);
  assert.equal(store.rows.length, 2);
  assert.equal(calls.labels.length + calls.comments.length + calls.status.length, 0);
});

test("forward move clears sent-back labels", async () => {
  const { deps, calls } = setup({ item: { labels: ["sent-back", "needs-backward-note"] } });
  await handleEvent("projects_v2_item", statusEvent("In Progress", "Automated Testing", "pm-bot"), deps);
  assert.deepEqual(calls.removed, [[7, "sent-back"], [7, "needs-backward-note"]]);
});

test("a comment from a human satisfies the backward-note request", async () => {
  const { deps, calls } = setup();
  await handleEvent("issue_comment", { action: "created", repository: { full_name: "org/tracker" }, comment: { user: { login: "dev" } }, issue: { number: 7, labels: [{ name: "needs-backward-note" }] } }, deps);
  assert.deepEqual(calls.removed, [[7, "needs-backward-note"]]);
});

test("WIP: going over the Code Review limit warns that agents will stop", async () => {
  const { deps, calls } = setup({ counts: { "Code Review": 4 } });
  await handleEvent("projects_v2_item", statusEvent("Automated Testing", "Code Review", "pm-bot"), deps);
  assert.match(calls.comments[0][1], /Code Review\*\* is over its WIP limit \(4\/3\)\. Agents won't start/);
});

test("WIP: at the limit is fine", async () => {
  const { deps, calls } = setup({ counts: { "Code Review": 3 } });
  await handleEvent("projects_v2_item", statusEvent("Automated Testing", "Code Review", "pm-bot"), deps);
  assert.equal(calls.comments.length, 0);
});

test("ranking changes by someone other than the COO are flagged", async () => {
  const { deps, calls } = setup();
  const ev = { action: "reordered", projects_v2_item: { node_id: "ITEM1", project_node_id: "PROJ" }, sender: { login: "pat" } };
  await handleEvent("projects_v2_item", ev, deps);
  assert.match(calls.comments[0][1], /FYI @sam: @pat changed this item's position/);
  const coo = setup();
  await handleEvent("projects_v2_item", { ...ev, sender: { login: "sam" } }, coo.deps);
  assert.equal(coo.calls.comments.length, 0);
});

test("PR opened moves the linked item to Automated Testing", async () => {
  const { deps, calls } = setup({ item: { status: "In Progress" } });
  await handleEvent("pull_request", { action: "opened", repository: { full_name: "org/code" }, pull_request: { draft: false, body: "Item: #7" } }, deps);
  assert.deepEqual(calls.status, [["ITEM1", "Status", "Automated Testing"]]);
});

test("draft PRs and unlinked PRs don't move anything", async () => {
  const { deps, calls } = setup({ item: { status: "In Progress" } });
  await handleEvent("pull_request", { action: "opened", repository: { full_name: "org/code" }, pull_request: { draft: true, body: "Item: #7" } }, deps);
  await handleEvent("pull_request", { action: "opened", repository: { full_name: "org/code" }, pull_request: { draft: false, body: "no link" } }, deps);
  assert.equal(calls.status.length, 0);
});

test("green CI moves Automated Testing -> Code Review; red CI doesn't", async () => {
  const green = setup({ item: { status: "Automated Testing" }, prs: { 3: { state: "SUCCESS", body: "Item: #7", isDraft: false } } });
  await handleEvent("check_suite", { action: "completed", repository: { full_name: "org/code" }, check_suite: { pull_requests: [{ number: 3 }] } }, green.deps);
  assert.deepEqual(green.calls.status, [["ITEM1", "Status", "Code Review"]]);
  const red = setup({ item: { status: "Automated Testing" }, prs: { 3: { state: "FAILURE", body: "Item: #7" } } });
  await handleEvent("check_suite", { action: "completed", repository: { full_name: "org/code" }, check_suite: { pull_requests: [{ number: 3 }] } }, red.deps);
  assert.equal(red.calls.status.length, 0);
});

test("merge moves Code Review -> Staging, but never skips PO stages", async () => {
  const { deps, calls } = setup({ item: { status: "Code Review" } });
  await handleEvent("pull_request", { action: "closed", repository: { full_name: "org/code" }, pull_request: { merged: true, body: "Item: #7" } }, deps);
  assert.deepEqual(calls.status, [["ITEM1", "Status", "Staging"]]);
  const late = setup({ item: { status: "PO Acceptance" } });
  await handleEvent("pull_request", { action: "closed", repository: { full_name: "org/code" }, pull_request: { merged: true, body: "Item: #7" } }, late.deps);
  assert.equal(late.calls.status.length, 0);
});

test("needs-info on an email submission emails the latest human comment", async () => {
  const raw = buildIssue({ submitterName: "Pat (PO)", subject: "chips", text: "t", receivedAt: "now" });
  const comments = [{ user: { login: "sam" }, body: "Which animals?" }, { user: { login: "pm-bot" }, body: "bot" }];
  const { deps, calls } = setup({ comments });
  await handleEvent("issues", { action: "labeled", label: { name: "needs-info" }, sender: { login: "sam" }, repository: { full_name: "org/tracker" }, issue: { number: 7, title: "chips", body: raw.body } }, deps);
  assert.equal(calls.mail[0].to, "pat@x.com");
  assert.match(calls.mail[0].subject, /^\[#7\] Question about: chips/);
  assert.match(calls.mail[0].text, /Which animals\?/);
  assert.match(calls.comments[0][1], /Question emailed to Pat \(PO\)/);
});

test("needs-info on a GitHub submission does nothing extra", async () => {
  const { deps, calls } = setup();
  const r = await handleEvent("issues", { action: "labeled", label: { name: "needs-info" }, repository: { full_name: "org/tracker" }, issue: { number: 7, body: "form body" } }, deps);
  assert.match(r, /not an email submission/);
  assert.equal(calls.mail.length, 0);
});

test("Triage -> Backlog requires the triage fields and an initiative decision", async () => {
  const { deps, calls } = setup({ item: { status: "Triage", fields: { Area: "Provider" }, hasParent: false } });
  const r = await handleEvent("projects_v2_item", statusEvent("Triage", "Backlog"), deps);
  assert.match(r, /triage incomplete/);
  assert.deepEqual(calls.status, [["ITEM1", "Status", "Triage"]]);
  assert.match(calls.comments[0][1], /Size[\s\S]*Draft Priority[\s\S]*initiative/);
  const ok = setup({ item: { status: "Triage", fields: { Area: "Provider", Size: "S", Priority: "P3" }, hasParent: false, labels: ["initiative:none"] } });
  await handleEvent("projects_v2_item", statusEvent("Triage", "Backlog"), ok.deps);
  assert.equal(ok.calls.status.length, 0);
});

test("PO move to Production closes the issue as completed; rollback reopens it", async () => {
  const po = setup({ item: { state: "OPEN" } });
  await handleEvent("projects_v2_item", statusEvent("PO Acceptance", "Production", "pat"), po.deps);
  assert.deepEqual(po.calls.updates, [[7, { state: "closed", state_reason: "completed" }]]);
  const dev = setup({ item: { state: "OPEN" } });
  await handleEvent("projects_v2_item", statusEvent("PO Acceptance", "Production", "dev"), dev.deps);
  assert.equal(dev.calls.updates.length, 0);
  const back = setup({ item: { state: "CLOSED" } });
  await handleEvent("projects_v2_item", statusEvent("Production", "Staging", "dev"), back.deps);
  assert.deepEqual(back.calls.updates, [[7, { state: "open" }]]);
});

test("declined or merged issues are archived off the board; completed ones stay", async () => {
  const { deps, calls } = setup();
  for (const reason of ["not_planned", "duplicate", "completed"]) {
    await handleEvent("issues", { action: "closed", repository: { full_name: "org/tracker" }, issue: { number: 7, state_reason: reason } }, deps);
  }
  assert.deepEqual(calls.archived, ["ITEM1", "ITEM1"]);
});

test("initiatives join the Project without a stage; roadmap issue is not added", async () => {
  const { deps, calls } = setup();
  await handleEvent("issues", { action: "opened", repository: { full_name: "org/tracker" }, issue: { number: 40, node_id: "INI", labels: [{ name: "initiative" }] } }, deps);
  await handleEvent("issues", { action: "opened", repository: { full_name: "org/tracker" }, issue: { number: 41, node_id: "RM", labels: [{ name: "roadmap" }] } }, deps);
  assert.deepEqual(calls.added, ["INI"]);
  assert.equal(calls.status.length, 0);
});

test("quarter changes by anyone but the COO are flagged", async () => {
  const { deps, calls } = setup({ item: { labels: ["initiative"] } });
  const ev = statusEvent(null, "x", "pat");
  ev.changes.field_value = { field_name: "Quarter", to: { name: "2027 Q2" } };
  await handleEvent("projects_v2_item", ev, deps);
  assert.match(calls.comments[0][1], /FYI @sam: @pat changed this initiative's quarter to \*\*2027 Q2\*\*/);
});
