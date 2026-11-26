import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRoadmap, renderRoadmap, progressBar } from "../lib/roadmap.js";
import { refreshRoadmap } from "../worker/roadmap-job.js";
import { config } from "./helpers.js";

const items = [
  { number: 40, title: "Manage microchips", labels: ["initiative"], fields: { Quarter: "2027 Q1" }, status: null,
    subIssues: [
      { number: 41, title: "Chip lookup", state: "CLOSED", stateReason: "COMPLETED" },
      { number: 42, title: "Chip transfer", state: "OPEN" },
      { number: 43, title: "Dropped idea", state: "CLOSED", stateReason: "NOT_PLANNED" },
    ] },
  { number: 41, title: "Chip lookup", labels: [], fields: { Size: "M" }, status: "Production", hasParent: true },
  { number: 42, title: "Chip transfer", labels: [], fields: { Size: "L" }, status: "Code Review", hasParent: true },
  { number: 50, title: "Dispute SLAs", labels: ["initiative"], fields: {}, status: null, subIssues: [{ number: 51, title: "SLA timer", state: "OPEN" }] },
  { number: 60, title: "Old initiative", labels: ["initiative"], fields: { Quarter: "2026 Q4" }, subIssues: [] },
  { number: 70, title: "Refactor auth", labels: ["initiative:none"], fields: {}, status: "Backlog", hasParent: false },
  { number: 71, title: "Undecided thing", labels: [], fields: {}, status: "Ready", hasParent: false },
  { number: 72, title: "New in triage", labels: [], fields: {}, status: "Triage", hasParent: false },
];

test("roadmap groups initiatives by quarter with Production-based progress", () => {
  const r = buildRoadmap(items, config);
  assert.deepEqual(r.quarters.map((q) => q.name), ["2027 Q1", "2027 Q2", "2027 Q3"]);
  const chips = r.quarters[0].initiatives[0];
  assert.equal(chips.total, 2); // not-planned sub-issue excluded
  assert.equal(chips.done, 1);
  assert.deepEqual(chips.features.map((f) => [f.number, f.status, f.size]), [[41, "Production", "M"], [42, "Code Review", "L"]]);
  assert.deepEqual(chips.warnings, []);
});

test("roadmap flags thin, unscheduled and out-of-window initiatives, and undecided items", () => {
  const r = buildRoadmap(items, config);
  assert.equal(r.unscheduled[0].number, 50);
  assert.ok(r.unscheduled[0].warnings.some((w) => /1 feature; .*at least 2/.test(w)));
  assert.ok(r.unscheduled[0].warnings.includes("no quarter set"));
  assert.equal(r.otherQuarters[0].number, 60);
  assert.equal(r.unlinkedMarked, 1);
  assert.deepEqual(r.unlinkedUndecided.map((i) => i.number), [71]); // triage items excluded
});

test("rendered roadmap is readable markdown", () => {
  const md = renderRoadmap(buildRoadmap(items, config), { updatedAt: "2026-11-26 12:00 UTC" });
  assert.match(md, /## 2027 Q1\n\n### Manage microchips \(#40\)\n`■■■■■□□□□□` \*\*1 of 2\*\* features in production/);
  assert.match(md, /\| #41 Chip lookup \| ✅ Production \| M \|/);
  assert.match(md, /## 2027 Q2\n\n_No initiatives yet._/);
  assert.match(md, /## Initiatives without a quarter[\s\S]*⚠️ no quarter set/);
  assert.match(md, /⚠️ 1 item\(s\) with no initiative decision:\n  - #71 Undecided thing \(Ready\)/);
});

test("progress bar edge cases", () => {
  assert.equal(progressBar(0, 0, 4), "□□□□");
  assert.equal(progressBar(3, 3, 4), "■■■■");
});

function fakeGh({ existing = [], body = "" } = {}) {
  const calls = { created: [], updated: [] };
  return {
    calls,
    listOpenIssues: async () => existing,
    getIssue: async () => ({ body }),
    createIssue: async (i) => { calls.created.push(i); return { number: 99 }; },
    updateIssue: async (n, f) => calls.updated.push([n, f]),
  };
}
const deps = (gh, now = "2026-11-26T12:00:00Z") => ({ config, gh, project: { listItems: async () => items }, now: () => new Date(now) });

test("roadmap job creates the issue once, then updates only on real changes", async () => {
  const gh = fakeGh();
  assert.match(await refreshRoadmap(deps(gh)), /created roadmap issue #99/);
  assert.deepEqual(gh.calls.created[0].labels, ["roadmap", "skip-intake"]);

  const body = gh.calls.created[0].body;
  const same = fakeGh({ existing: [{ number: 99, labels: [{ name: "roadmap" }] }], body });
  assert.match(await refreshRoadmap(deps(same, "2026-11-26T13:00:00Z")), /unchanged/);

  const stale = fakeGh({ existing: [{ number: 99, labels: [{ name: "roadmap" }] }], body: "old" });
  assert.match(await refreshRoadmap(deps(stale)), /updated/);
  assert.equal(stale.calls.updated[0][0], 99);
});
