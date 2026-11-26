// Board CLI for agents and the developer.
//   node scripts/board.js wip               WIP per stage
//   node scripts/board.js can-start         exit 0 if an agent may start new work, 1 if not
//   node scripts/board.js start <issue#>    check WIP + item is Ready, then move it to In Progress
// env: GITHUB_TOKEN (project read/write), TRACKER_REPO (optional; defaults to board/config.json)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { makeGitHub } from "../lib/github.js";
import { makeProject } from "../lib/project.js";
import { wipStatus, canStartNewWork } from "../lib/board.js";
import { PROJECT_FIELDS as F } from "../lib/fields.js";

export async function run(argv, { config, project, out = console.log }) {
  const [cmd, arg] = argv;
  if (cmd === "wip") {
    const counts = await project.countByStatus();
    for (const s of config.stages) {
      const w = wipStatus(config, counts).find((x) => x.name === s.name);
      out(`${s.name.padEnd(18)} ${String(counts[s.name] ?? 0).padStart(3)}${w ? ` / ${w.limit}${w.over ? "  OVER" : w.full ? "  FULL" : ""}` : ""}`);
    }
    return 0;
  }
  if (cmd === "can-start" || cmd === "start") {
    const verdict = canStartNewWork(config, await project.countByStatus());
    if (!verdict.ok) {
      out(`Do not start new work: ${verdict.reasons.join("; ")}`);
      return 1;
    }
    if (cmd === "can-start") { out("OK to start new work"); return 0; }
    const n = Number(arg);
    if (!n) { out("Usage: start <issue number>"); return 2; }
    const item = await project.findItemByIssue(config.trackerRepo, n);
    if (!item) { out(`#${n} is not on the board`); return 1; }
    if (item.status !== "Ready") { out(`#${n} is in ${item.status}, not Ready`); return 1; }
    await project.setSingleSelect(item.itemId, F.status, "In Progress");
    out(`#${n} moved to In Progress. Put "Item: #${n}" in your PR description so the board follows it.`);
    return 0;
  }
  out("Usage: board.js wip | can-start | start <issue#>");
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const local = JSON.parse(readFileSync(new URL("../board/config.json", import.meta.url), "utf8"));
  const repo = process.env.TRACKER_REPO ?? local.trackerRepo;
  const gh = makeGitHub({ token: process.env.GITHUB_TOKEN, repo });
  // Always use the live config from the tracker repo so WIP limits edited there apply immediately.
  const config = process.env.TRACKER_REPO ? JSON.parse(await gh.getFile("board/config.json")) : local;
  const project = makeProject({ gh, owner: config.project.owner, number: config.project.number });
  process.exit(await run(process.argv.slice(2), { config, project }));
}
