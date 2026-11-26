// Single source of truth for intake field values and how they map to GitHub labels.
// Submission fields (side, type) are stored as labels so that agents can set them
// with a plain `gh issue create --label`. Triage fields (area, size, priority,
// initiative) are added later as GitHub Project fields by the COO/TPM.

export const SIDES = ["provider", "consumer", "arbitrator", "platform"];
export const TYPES = ["feature", "bug", "tech-debt", "idea"];

export const LABELS = {
  triage: "triage",
  possibleDuplicate: "possible-duplicate",
  needsManualIntake: "needs-manual-intake",
  viaEmail: "via:email",
  skipIntake: "skip-intake",
  side: (s) => `side:${s}`,
  type: (t) => `type:${t}`,
};

// Colors used by scripts/setup-labels.js.
export const LABEL_DEFS = [
  { name: LABELS.triage, color: "fbca04", description: "New item awaiting COO/TPM triage" },
  { name: LABELS.possibleDuplicate, color: "d93f0b", description: "Intake agent suspects a duplicate; see comment" },
  { name: LABELS.needsManualIntake, color: "b60205", description: "Intake agent could not structure this item" },
  { name: LABELS.viaEmail, color: "c5def5", description: "Submitted by email" },
  { name: LABELS.skipIntake, color: "ededed", description: "Intake agent ignores this issue" },
  ...SIDES.map((s) => ({ name: LABELS.side(s), color: "0e8a16", description: `Serves the ${s} side` })),
  ...TYPES.map((t) => ({ name: LABELS.type(t), color: "1d76db", description: `Type: ${t}` })),
];
