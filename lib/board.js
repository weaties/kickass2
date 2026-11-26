// Pure board rules. No I/O: everything here is unit-tested directly.
import { LABELS, PROJECT_FIELDS as F } from "./fields.js";

export function stageIndex(config, name) {
  return config.stages.findIndex((s) => s.name === name);
}

export function stage(config, name) {
  return config.stages.find((s) => s.name === name) ?? null;
}

/** Backward = to an earlier stage, except out of Triage (Triage is an inbox, not a stage of work). */
export function isBackward(config, from, to) {
  const f = stageIndex(config, from);
  const t = stageIndex(config, to);
  return f > 0 && t >= 0 && t < f;
}

export function hasRole(config, role, login) {
  return (config.people?.[role] ?? []).includes(login);
}

export const isBot = (config, login) => hasRole(config, "bots", login) || /\[bot\]$/.test(login ?? "");

/** Triage -> Backlog: the COO/TPM's triage fields must be filled in. */
export function acceptanceProblems(item) {
  const p = [];
  const f = item.fields ?? {};
  if (!f[F.area]) p.push("Area is not set");
  if (!f[F.size]) p.push("Size (S/M/L) is not set");
  if (!f[F.priority]) p.push("Draft Priority is not set");
  if (!item.hasParent && !item.labels.includes(LABELS.initiativeNone)) p.push(`Not linked to an initiative (make it a sub-issue of one, or add the \`${LABELS.initiativeNone}\` label)`);
  return p;
}

/** Initiatives and the roadmap issue are planning objects, not work items. */
export function isPlanningIssue(labels) {
  return labels.includes(LABELS.initiative) || labels.includes(LABELS.roadmap);
}

/**
 * Definition of Ready (Backlog -> Ready). Returns a list of human-readable problems; empty = ready.
 * item: { fields: {Area, Size, ...}, labels: [names], hasParent: bool, body: string }
 */
export function readinessProblems(item) {
  const p = [];
  const f = item.fields ?? {};
  if (!f[F.area]) p.push("Area is not set");
  if (!f[F.size]) p.push("Size (S/M/L) is not set");
  if (!f[F.priority]) p.push("Priority is not set");
  if (!f[F.capacity]) p.push("Capacity (Product or Engineering) is not set");
  if (f[F.capacity] === "Product" && f[F.signoff] !== "Agreed") p.push("Priority is not yet agreed with the PO (Signoff must be Agreed)");
  if (!item.hasParent && !item.labels.includes(LABELS.initiativeNone)) p.push(`Not linked to an initiative (make it a sub-issue of one, or add the \`${LABELS.initiativeNone}\` label)`);
  if (!/acceptance criteria/i.test(item.body ?? "")) p.push("No \"Acceptance criteria\" section in the description");
  if (item.labels.includes(LABELS.needsInfo)) p.push("An open question to the submitter is still pending (`needs-info`)");
  return p;
}

/** counts: {stageName: n}. Returns stages at or over their limit. */
export function wipStatus(config, counts) {
  return config.stages
    .filter((s) => Number.isFinite(s.wip))
    .map((s) => ({ name: s.name, count: counts[s.name] ?? 0, limit: s.wip, blocksNewWork: !!s.blocksNewWork }))
    .map((s) => ({ ...s, full: s.count >= s.limit, over: s.count > s.limit }));
}

/** Can an agent start a new item? Blocked when any blocksNewWork stage is full or In Progress is full. */
export function canStartNewWork(config, counts) {
  const reasons = wipStatus(config, counts)
    .filter((s) => s.full && (s.blocksNewWork || s.name === "In Progress"))
    .map((s) => `${s.name} is at its WIP limit (${s.count}/${s.limit})`);
  return { ok: reasons.length === 0, reasons };
}

/** "Item: #123" (or "Item: owner/repo#123") in a PR body links the PR to a tracker item. */
export function linkedItemNumbers(prBody) {
  const out = new Set();
  for (const m of (prBody ?? "").matchAll(/^\s*Items?:\s*(.+)$/gim)) {
    for (const n of m[1].matchAll(/(?:[\w.-]+\/[\w.-]+)?#(\d+)/g)) out.add(Number(n[1]));
  }
  return [...out];
}

/** Automatic PR-driven moves: only move forward from the expected stages. */
export const PR_MOVES = {
  opened: { from: ["Ready", "In Progress"], to: "Automated Testing" },
  checksPassed: { from: ["Automated Testing"], to: "Code Review" },
  merged: { from: ["Automated Testing", "Code Review"], to: "Staging" },
};

export function today(now = new Date()) {
  return now.toISOString().slice(0, 10);
}
