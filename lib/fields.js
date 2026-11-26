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

// Board-stage labels (stage 2).
LABELS.sentBack = "sent-back";
LABELS.needsBackwardNote = "needs-backward-note";
LABELS.needsInfo = "needs-info";
LABELS.initiativeNone = "initiative:none";
LABELS.initiative = "initiative";
LABELS.roadmap = "roadmap";

LABEL_DEFS.push(
  { name: LABELS.sentBack, color: "e99695", description: "Moved backward on the board; see note" },
  { name: LABELS.needsBackwardNote, color: "b60205", description: "Moved backward without a note; please explain" },
  { name: LABELS.needsInfo, color: "d876e3", description: "Triage asked the submitter a question" },
  { name: LABELS.initiativeNone, color: "bfdadc", description: "Deliberately not tied to a roadmap initiative" },
  { name: LABELS.initiative, color: "5319e7", description: "Roadmap initiative; its features are sub-issues" },
  { name: LABELS.roadmap, color: "ededed", description: "The generated roadmap issue" },
);

// GitHub Project custom fields (created by scripts/setup-project.js). Status options come from board/config.json.
export const PROJECT_FIELDS = {
  status: "Status",
  area: "Area",
  size: "Size",
  priority: "Priority",
  signoff: "Signoff",
  capacity: "Capacity",
  stageSince: "Stage since",
  quarter: "Quarter",
};

export const SEED_OPTIONS = {
  [PROJECT_FIELDS.area]: ["Provider", "Consumer", "Arbitrator", "Platform: Payments", "Platform: Accounts"],
  [PROJECT_FIELDS.size]: ["S", "M", "L"],
  [PROJECT_FIELDS.priority]: ["P1", "P2", "P3"],
  [PROJECT_FIELDS.signoff]: ["Pending", "Agreed"],
  [PROJECT_FIELDS.capacity]: ["Product", "Engineering"],
};
