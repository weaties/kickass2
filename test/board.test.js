import { test } from "node:test";
import assert from "node:assert/strict";
import { isBackward, readinessProblems, canStartNewWork, wipStatus, linkedItemNumbers, isBot } from "../lib/board.js";
import { run } from "../scripts/board.js";
import { verifySignature } from "../worker/signature.js";
import { threadNumber, stripQuotedReply, emailForName, parseAllowlist } from "../worker/email.js";
import { makeMemoryStore } from "../worker/store.js";

import { config } from "./helpers.js";

test("config stages match the spec, with starting WIP limits", () => {
  assert.deepEqual(config.stages.map((s) => s.name), ["Triage", "Backlog", "Ready", "In Progress", "Automated Testing", "Code Review", "Staging", "PO Acceptance", "Production"]);
  const limits = Object.fromEntries(config.stages.filter((s) => s.wip).map((s) => [s.name, s.wip]));
  assert.deepEqual(limits, { "In Progress": 5, "Code Review": 3, Staging: 3, "PO Acceptance": 3 });
});

test("backward moves", () => {
  assert.equal(isBackward(config, "Code Review", "In Progress"), true);
  assert.equal(isBackward(config, "In Progress", "Code Review"), false);
  assert.equal(isBackward(config, "Triage", "Backlog"), false);
  assert.equal(isBackward(config, null, "Triage"), false);
});

const readyItem = {
  fields: { Area: "Provider", Size: "M", Priority: "P2", Capacity: "Product", Signoff: "Agreed" },
  labels: [],
  hasParent: true,
  body: "### Acceptance criteria\n- works",
};

test("Definition of Ready passes for a complete item", () => {
  assert.deepEqual(readinessProblems(readyItem), []);
});

test("Definition of Ready lists every gap", () => {
  const p = readinessProblems({ fields: { Capacity: "Product" }, labels: ["needs-info"], hasParent: false, body: "" });
  assert.equal(p.length, 7);
  assert.ok(p.some((x) => /Signoff/.test(x)));
  assert.ok(p.some((x) => /initiative/.test(x)));
});

test("Engineering-capacity items need no PO signoff; initiative:none counts as linked", () => {
  const eng = { ...readyItem, fields: { ...readyItem.fields, Capacity: "Engineering", Signoff: null }, hasParent: false, labels: ["initiative:none"] };
  assert.deepEqual(readinessProblems(eng), []);
});

test("Code Review full blocks new work; other stages only warn", () => {
  assert.equal(canStartNewWork(config, { "Code Review": 2 }).ok, true);
  const v = canStartNewWork(config, { "Code Review": 3 });
  assert.equal(v.ok, false);
  assert.match(v.reasons[0], /Code Review is at its WIP limit \(3\/3\)/);
  assert.equal(canStartNewWork(config, { "In Progress": 5 }).ok, false);
  assert.equal(canStartNewWork(config, { Staging: 9 }).ok, true);
  assert.equal(wipStatus(config, { Staging: 4 }).find((s) => s.name === "Staging").over, true);
});

test("PR body links", () => {
  assert.deepEqual(linkedItemNumbers("Fixes stuff\n\nItem: #12\nItems: org/tracker#14, #15"), [12, 14, 15]);
  assert.deepEqual(linkedItemNumbers("closes #3"), []);
});

test("bots", () => {
  assert.equal(isBot(config, "pm-bot"), true);
  assert.equal(isBot(config, "dependabot[bot]"), true);
  assert.equal(isBot(config, "pat"), false);
});

test("webhook signature verification", async () => {
  const body = '{"a":1}';
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("s3cret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  const sig = "sha256=" + [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifySignature("s3cret", body, sig), true);
  assert.equal(await verifySignature("wrong", body, sig), false);
  assert.equal(await verifySignature("s3cret", body, null), false);
  assert.equal(await verifySignature(undefined, body, sig), false);
});

test("email threading helpers", () => {
  assert.equal(threadNumber("Re: [#42] Question about: chips"), 42);
  assert.equal(threadNumber("Re: chips [#7]"), 7);
  assert.equal(threadNumber("chips"), null);
  assert.equal(stripQuotedReply("Yes, providers only.\n\nOn Mon, Pat wrote:\n> old"), "Yes, providers only.");
  assert.equal(stripQuotedReply("a\n> quoted\nb"), "a\nb");
  assert.equal(emailForName(parseAllowlist('{"p@x.com":"Pat"}'), "Pat"), "p@x.com");
});

test("memory store tracks last status per item", async () => {
  const s = makeMemoryStore();
  await s.logTransition({ itemId: "A", to: "Triage", at: "1" });
  await s.logTransition({ itemId: "A", from: "Triage", to: "Backlog", at: "2" });
  assert.equal(await s.lastStatus("A"), "Backlog");
  assert.equal(await s.lastStatus("B"), null);
});

function fakeProject(items, counts = {}) {
  const moves = [];
  return {
    moves,
    countByStatus: async () => counts,
    findItemByIssue: async (_r, n) => items[n] ?? null,
    setSingleSelect: async (itemId, field, value) => moves.push([itemId, field, value]),
  };
}

test("board CLI: start refuses when Code Review is full", async () => {
  const out = [];
  const code = await run(["start", "5"], { config, project: fakeProject({}, { "Code Review": 3 }), out: (l) => out.push(l) });
  assert.equal(code, 1);
  assert.match(out[0], /Do not start new work/);
});

test("board CLI: start moves a Ready item to In Progress", async () => {
  const project = fakeProject({ 5: { itemId: "I5", status: "Ready" }, 6: { itemId: "I6", status: "Backlog" } });
  assert.equal(await run(["start", "5"], { config, project, out: () => {} }), 0);
  assert.deepEqual(project.moves, [["I5", "Status", "In Progress"]]);
  assert.equal(await run(["start", "6"], { config, project, out: () => {} }), 1);
  assert.equal(await run(["can-start"], { config, project, out: () => {} }), 0);
});
