import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAllowlist, lookupSubmitter, cleanSubject, buildIssue, confirmationText, MAX_BODY_CHARS } from "../worker/email.js";
import { makeGitHub } from "../lib/github.js";

test("allowlist lookup is case-insensitive and unknown senders get null", () => {
  const al = parseAllowlist('{"PO@Example.com": "Pat (PO)"}');
  assert.equal(lookupSubmitter(al, "po@example.COM"), "Pat (PO)");
  assert.equal(lookupSubmitter(al, "stranger@example.com"), null);
  assert.equal(lookupSubmitter(parseAllowlist(undefined), "po@example.com"), null);
});

test("cleanSubject strips reply prefixes", () => {
  assert.equal(cleanSubject("Re: Fwd: RE: chip tracking"), "chip tracking");
  assert.equal(cleanSubject("  "), "(no subject)");
  assert.equal(cleanSubject(undefined), "(no subject)");
});

test("buildIssue quotes the text, records name not email, and labels for triage", () => {
  const issue = buildIssue({ submitterName: "Pat (PO)", subject: "Re: idea", text: "line1\nline2", receivedAt: "2026-11-26T00:00:00Z", attachmentCount: 2 });
  assert.equal(issue.title, "idea");
  assert.match(issue.body, /\*\*Submitter:\*\* Pat \(PO\)/);
  assert.match(issue.body, /\*\*Channel:\*\* email/);
  assert.match(issue.body, /> line1\n> line2/);
  assert.match(issue.body, /2 attachment\(s\)/);
  assert.doesNotMatch(issue.body, /@/);
  assert.deepEqual(issue.labels, ["triage", "via:email"]);
});

test("buildIssue truncates very long bodies", () => {
  const issue = buildIssue({ submitterName: "A", subject: "x", text: "a".repeat(MAX_BODY_CHARS + 50), receivedAt: "t" });
  assert.match(issue.body, /truncated/);
});

test("confirmation mentions issue number and uses first name", () => {
  const t = confirmationText({ submitterName: "Pat (PO)", issueNumber: 42, title: "chip tracking" });
  assert.match(t, /^Hi Pat,/);
  assert.match(t, /we've got it/);
  assert.match(t, /#42/);
});

test("GitHub client createIssue posts to the repo and surfaces errors", async () => {
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ number: 7 }) }; };
  const res = await makeGitHub({ token: "t", repo: "o/r", fetchImpl: ok }).createIssue({ title: "T", body: "B", labels: ["triage"] });
  assert.equal(res.number, 7);
  assert.equal(seen.url, "https://api.github.com/repos/o/r/issues");
  assert.deepEqual(JSON.parse(seen.init.body).labels, ["triage"]);
  const bad = async () => ({ ok: false, status: 403, text: async () => "nope" });
  await assert.rejects(makeGitHub({ token: "t", repo: "o/r", fetchImpl: bad }).createIssue({ title: "T", body: "B", labels: [] }), /403/);
});
