// Parse the body GitHub produces from .github/ISSUE_TEMPLATE/submit.yml:
//   ### Heading\n\nvalue\n\n### Heading\n\n_No response_
import { SIDES, TYPES } from "../shared/fields.js";

const HEADINGS = {
  description: "Description",
  side: "Which side does it serve?",
  type: "Type",
  submitter: "Submitter (if not you)",
};

export function parseSections(body) {
  const sections = {};
  const parts = (body ?? "").split(/^### +/m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const heading = (nl === -1 ? part : part.slice(0, nl)).trim();
    const value = (nl === -1 ? "" : part.slice(nl + 1)).trim();
    sections[heading] = value === "_No response_" ? "" : value;
  }
  return sections;
}

/** Returns null when the body is not an intake-form submission. */
export function parseForm(body) {
  const s = parseSections(body);
  if (!(HEADINGS.description in s) || !(HEADINGS.side in s)) return null;
  const norm = (v) => (v ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  const side = norm(s[HEADINGS.side]);
  const type = norm(s[HEADINGS.type]);
  return {
    description: s[HEADINGS.description] ?? "",
    side: SIDES.includes(side) ? side : null,
    type: TYPES.includes(type) ? type : null,
    submitter: (s[HEADINGS.submitter] ?? "").trim() || null,
  };
}

/** Email-created issues carry "**Submitter:** Name" and "**Channel:** email". */
export function parseEmailHeader(body) {
  const submitter = /^\*\*Submitter:\*\*\s*(.+)$/m.exec(body ?? "")?.[1]?.trim() ?? null;
  const isEmail = /^\*\*Channel:\*\*\s*email\s*$/m.test(body ?? "");
  return { submitter, isEmail };
}
