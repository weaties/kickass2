// Build and render the roadmap from project items. Pure functions.
import { LABELS, PROJECT_FIELDS as F } from "./fields.js";

const DROPPED = new Set(["NOT_PLANNED", "DUPLICATE"]);

/**
 * items: flattened project items (see lib/project.js listItems), each with
 *   { number, title, state, stateReason, status, fields, labels, hasParent, subIssues: [{number,title,state,stateReason}] }
 */
export function buildRoadmap(items, config) {
  const quarters = config.roadmap?.quarters ?? [];
  const minFeatures = config.roadmap?.minFeaturesPerInitiative ?? 2;
  const byNumber = new Map(items.map((i) => [i.number, i]));

  const initiatives = items
    .filter((i) => i.labels.includes(LABELS.initiative) && !DROPPED.has(i.stateReason))
    .map((ini) => {
      const features = (ini.subIssues ?? [])
        .filter((s) => !DROPPED.has(s.stateReason))
        .map((s) => {
          const onBoard = byNumber.get(s.number);
          const status = onBoard?.status ?? (s.state === "CLOSED" ? "Production" : "Not on board");
          return { number: s.number, title: s.title, status, size: onBoard?.fields?.[F.size] ?? null, done: status === "Production" };
        });
      const done = features.filter((f) => f.done).length;
      const warnings = [];
      if (features.length < minFeatures) warnings.push(`has ${features.length} feature${features.length === 1 ? "" : "s"}; an initiative should group at least ${minFeatures}`);
      const quarter = ini.fields?.[F.quarter] ?? null;
      if (!quarter) warnings.push("no quarter set");
      return { number: ini.number, title: ini.title, quarter, features, done, total: features.length, warnings };
    });

  const work = items.filter((i) => i.number && !i.labels.includes(LABELS.initiative) && !i.labels.includes(LABELS.roadmap) && i.status && i.status !== "Triage");
  const unlinked = work.filter((i) => !i.hasParent);
  return {
    quarters: quarters.map((q) => ({ name: q, initiatives: initiatives.filter((i) => i.quarter === q) })),
    otherQuarters: initiatives.filter((i) => i.quarter && !quarters.includes(i.quarter)),
    unscheduled: initiatives.filter((i) => !i.quarter),
    unlinkedMarked: unlinked.filter((i) => i.labels.includes(LABELS.initiativeNone)).length,
    unlinkedUndecided: unlinked.filter((i) => !i.labels.includes(LABELS.initiativeNone)).map((i) => ({ number: i.number, title: i.title, status: i.status })),
  };
}

export function progressBar(done, total, width = 10) {
  if (!total) return "□".repeat(width);
  const filled = Math.round((done / total) * width);
  return "■".repeat(filled) + "□".repeat(width - filled);
}

function renderInitiative(ini) {
  const lines = [
    `### ${ini.title} (#${ini.number})`,
    `\`${progressBar(ini.done, ini.total)}\` **${ini.done} of ${ini.total}** features in production`,
    "",
  ];
  if (ini.features.length) {
    lines.push("| Feature | Stage | Size |", "|---|---|---|");
    for (const f of ini.features) lines.push(`| #${f.number} ${f.title} | ${f.done ? "✅ Production" : f.status} | ${f.size ?? ""} |`);
    lines.push("");
  }
  for (const w of ini.warnings) lines.push(`> ⚠️ ${w}`);
  if (ini.warnings.length) lines.push("");
  return lines;
}

export function renderRoadmap(roadmap, { updatedAt }) {
  const out = [
    "# Roadmap",
    "",
    `_Generated automatically from the board · updated ${updatedAt} · owned by the COO/TPM. Don't edit this text; change initiatives, quarters and sub-issues instead._`,
    "",
  ];
  for (const q of roadmap.quarters) {
    out.push(`## ${q.name}`, "");
    if (!q.initiatives.length) out.push("_No initiatives yet._", "");
    for (const ini of q.initiatives) out.push(...renderInitiative(ini));
  }
  if (roadmap.otherQuarters.length) {
    out.push("## Other quarters", "");
    for (const ini of roadmap.otherQuarters) out.push(...renderInitiative({ ...ini, title: `${ini.title} · ${ini.quarter}` }));
  }
  if (roadmap.unscheduled.length) {
    out.push("## Initiatives without a quarter", "");
    for (const ini of roadmap.unscheduled) out.push(...renderInitiative(ini));
  }
  out.push("## Work not tied to an initiative", "", `- ${roadmap.unlinkedMarked} item(s) deliberately marked \`initiative:none\``);
  if (roadmap.unlinkedUndecided.length) {
    out.push(`- ⚠️ ${roadmap.unlinkedUndecided.length} item(s) with no initiative decision:`);
    for (const i of roadmap.unlinkedUndecided) out.push(`  - #${i.number} ${i.title} (${i.status})`);
  }
  out.push("", "<!-- roadmap:generated -->");
  return out.join("\n");
}
