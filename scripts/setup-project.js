// One-time (idempotent): create the org Project and its fields from board/config.json.
//   GITHUB_TOKEN=<classic PAT with project + repo scopes, or fine-grained with org Projects RW> node scripts/setup-project.js [--create] [--reset-status]
//
// --create        create the Project if config.project.number doesn't exist yet (prints the new number)
// --reset-status  replace Status options even if they differ (clears Status on existing items!)
import { readFileSync } from "node:fs";
import { makeGitHub } from "../lib/github.js";
import { PROJECT_FIELDS as F, SEED_OPTIONS } from "../lib/fields.js";

const COLORS = ["GRAY", "BLUE", "PURPLE", "YELLOW", "ORANGE", "PINK", "RED", "GREEN", "GREEN"];
const args = new Set(process.argv.slice(2));
const config = JSON.parse(readFileSync(new URL("../board/config.json", import.meta.url), "utf8"));
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("Set GITHUB_TOKEN");
const gh = makeGitHub({ token, repo: config.trackerRepo });
const { owner, number } = config.project;

let project = (await gh.graphql(
  `query($o: String!, $n: Int!) { organization(login: $o) { id projectV2(number: $n) { id title url
    fields(first: 50) { nodes { ... on ProjectV2FieldCommon { id name } ... on ProjectV2SingleSelectField { options { name } } } } } } }`,
  { o: owner, n: number },
).catch((e) => ({ error: e })));

let projectId = project.organization?.projectV2?.id;
let fields = project.organization?.projectV2?.fields?.nodes ?? [];
if (!projectId) {
  if (!args.has("--create")) throw new Error(`Project ${owner}#${number} not found. Re-run with --create.`);
  const org = await gh.graphql(`query($o: String!) { organization(login: $o) { id } }`, { o: owner });
  const [ro, rn] = config.trackerRepo.split("/");
  const repo = await gh.graphql(`query($o: String!, $n: String!) { repository(owner: $o, name: $n) { id } }`, { o: ro, n: rn });
  const created = await gh.graphql(
    `mutation($owner: ID!, $repo: ID!) { createProjectV2(input: {ownerId: $owner, repositoryId: $repo, title: "Product board"}) {
      projectV2 { id number url fields(first: 50) { nodes { ... on ProjectV2FieldCommon { id name } ... on ProjectV2SingleSelectField { options { name } } } } } } }`,
    { owner: org.organization.id, repo: repo.repository.id },
  );
  const p = created.createProjectV2.projectV2;
  projectId = p.id;
  fields = p.fields.nodes;
  console.log(`Created project #${p.number}: ${p.url}\n>>> Set "project.number": ${p.number} in board/config.json`);
}

const option = (name, i, palette = COLORS) => ({ name, color: palette[i % palette.length], description: "" });

// Status: options = configured stages.
const status = fields.find((f) => f.name === F.status);
const want = config.stages.map((s) => s.name);
const have = (status?.options ?? []).map((o) => o.name);
if (JSON.stringify(want) === JSON.stringify(have)) {
  console.log("Status options already match config");
} else if (have.length && !["Todo,In Progress,Done"].includes(have.join(",")) && !args.has("--reset-status")) {
  console.log(`Status options differ (have: ${have.join(", ")}). Rename options in the Project UI, or re-run with --reset-status (clears Status on items).`);
} else {
  await gh.graphql(
    `mutation($f: ID!, $o: [ProjectV2SingleSelectFieldOptionInput!]) { updateProjectV2Field(input: {fieldId: $f, singleSelectOptions: $o}) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`,
    { f: status.id, o: want.map((n, i) => option(n, i)) },
  );
  console.log(`Status options set: ${want.join(" → ")}`);
}

// Custom single-select fields (Quarter options come from config.roadmap.quarters).
for (const [name, opts] of Object.entries({ ...SEED_OPTIONS, [F.quarter]: config.roadmap.quarters })) {
  if (fields.some((f) => f.name === name)) { console.log(`Field "${name}" exists (edit options in the Project UI)`); continue; }
  await gh.graphql(
    `mutation($p: ID!, $n: String!, $o: [ProjectV2SingleSelectFieldOptionInput!]) { createProjectV2Field(input: {projectId: $p, dataType: SINGLE_SELECT, name: $n, singleSelectOptions: $o}) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`,
    { p: projectId, n: name, o: opts.map((n, i) => option(n, i, ["BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "PINK"])) },
  );
  console.log(`Created field "${name}": ${opts.join(", ")}`);
}

if (!fields.some((f) => f.name === F.stageSince)) {
  await gh.graphql(
    `mutation($p: ID!, $n: String!) { createProjectV2Field(input: {projectId: $p, dataType: DATE, name: $n}) { projectV2Field { ... on ProjectV2Field { id } } } }`,
    { p: projectId, n: F.stageSince },
  );
  console.log(`Created field "${F.stageSince}"`);
}
console.log("Done. Next: create the views by hand (docs/board.md → Views); the API cannot create views.");
