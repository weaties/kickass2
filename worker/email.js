// Pure helpers for the email Worker. No Cloudflare-only imports here, so this file
// is unit-tested under Node.

import { LABELS } from "../lib/fields.js";

export const MAX_BODY_CHARS = 20000;

/**
 * Parse the ALLOWLIST secret. Format: JSON object mapping email -> display name.
 *   {"po@example.com": "Pat (PO)", "dev@example.com": "Dev"}
 * Emails are kept out of the repo and out of issues; only names are published.
 */
export function parseAllowlist(raw) {
  if (!raw) return new Map();
  const obj = JSON.parse(raw);
  return new Map(Object.entries(obj).map(([email, name]) => [email.trim().toLowerCase(), String(name)]));
}

/** Reverse lookup: display name -> email (names in the allowlist must be unique). */
export function emailForName(allowlist, name) {
  for (const [email, n] of allowlist) if (n === name) return email;
  return null;
}

/** "Re: Question about: X [#42]" or "[#42] ..." -> 42 */
export function threadNumber(subject) {
  const m = /\[#(\d+)\]/.exec(subject ?? "");
  return m ? Number(m[1]) : null;
}

/** Keep only the new part of an email reply (drop quoted history and "On ... wrote:" lines). */
export function stripQuotedReply(text) {
  const lines = (text ?? "").split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From: /.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

export function lookupSubmitter(allowlist, fromAddress) {
  if (!fromAddress) return null;
  return allowlist.get(fromAddress.trim().toLowerCase()) ?? null;
}

/** Strip common reply prefixes so "Re: Fwd: idea" becomes "idea". */
export function cleanSubject(subject) {
  const s = (subject ?? "").replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, "").trim();
  return s || "(no subject)";
}

/**
 * Build the GitHub issue for a raw email submission. The triage bot later
 * rewrites title/body into the structured form; the original text is preserved.
 */
export function buildIssue({ submitterName, subject, text, receivedAt, attachmentCount = 0 }) {
  let body = (text ?? "").trim();
  let truncated = false;
  if (body.length > MAX_BODY_CHARS) {
    body = body.slice(0, MAX_BODY_CHARS);
    truncated = true;
  }
  const quoted = body ? body.split("\n").map((l) => `> ${l}`).join("\n") : "> (empty message)";
  const notes = [];
  if (truncated) notes.push(`Message truncated to ${MAX_BODY_CHARS} characters.`);
  if (attachmentCount > 0) notes.push(`${attachmentCount} attachment(s) were not imported.`);

  return {
    title: cleanSubject(subject),
    body: [
      `**Submitter:** ${submitterName}`,
      `**Channel:** email`,
      `**Received:** ${receivedAt}`,
      "",
      "### Original submission",
      quoted,
      ...(notes.length ? ["", `_${notes.join(" ")}_`] : []),
    ].join("\n"),
    labels: [LABELS.triage, LABELS.viaEmail],
  };
}

export function confirmationText({ submitterName, issueNumber, title }) {
  const first = submitterName.split(/[\s(]/)[0] || "there";
  return [
    `Hi ${first},`,
    "",
    `Thanks, we've got it. Your submission "${title}" is now item #${issueNumber} in Triage.`,
    "The COO/TPM reviews new items and will follow up if there are questions.",
    "To add details, just reply to this email.",
    "",
    "— Intake bot (automated reply)",
  ].join("\n");
}
