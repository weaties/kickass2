// Pure helpers for the email Worker. No Cloudflare-only imports here, so this file
// is unit-tested under Node.

import { LABELS } from "../shared/fields.js";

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
    "",
    "— Intake bot (automated reply)",
  ].join("\n");
}
