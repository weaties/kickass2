// Regenerate the roadmap issue from the board (runs on the Worker's cron).
import { buildRoadmap, renderRoadmap } from "../lib/roadmap.js";
import { LABELS } from "../lib/fields.js";

export async function refreshRoadmap({ config, gh, project, now }) {
  const items = await project.listItems();
  const body = renderRoadmap(buildRoadmap(items, config), { updatedAt: now().toISOString().slice(0, 16).replace("T", " ") + " UTC" });

  let number = config.roadmap?.issueNumber;
  if (!number) {
    const existing = (await gh.listOpenIssues()).find((i) => (i.labels ?? []).some((l) => (l.name ?? l) === LABELS.roadmap));
    number = existing?.number;
  }
  if (!number) {
    const created = await gh.createIssue({ title: "Roadmap", body, labels: [LABELS.roadmap, LABELS.skipIntake] });
    return `created roadmap issue #${created.number} (pin it, and set roadmap.issueNumber in board/config.json)`;
  }
  const current = await gh.getIssue(number);
  // Ignore the timestamp line when deciding whether anything changed.
  const strip = (b) => (b ?? "").replace(/updated [^·]+·/, "");
  if (strip(current.body) === strip(body)) return `roadmap #${number} unchanged`;
  await gh.updateIssue(number, { body });
  return `roadmap #${number} updated`;
}
