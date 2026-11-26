// GitHub Action entry point: runs on every newly opened issue.
//   env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_PATH, ANTHROPIC_API_KEY, INTAKE_MODEL (optional)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { LABELS } from "../../lib/fields.js";
import { parseForm, parseEmailHeader } from "./form.js";
import { classify, DEFAULT_MODEL } from "./classify.js";
import { PROCESSED_MARKER, renderEmailBody, renderComment, renderFailureComment } from "./render.js";
import { makeGitHub } from "../../lib/github.js";

export function shouldSkip(issue) {
  if (issue.pull_request) return "pull request";
  const labels = (issue.labels ?? []).map((l) => l.name ?? l);
  if (labels.includes(LABELS.skipIntake)) return "skip-intake label";
  if (labels.includes(LABELS.initiative) || labels.includes(LABELS.roadmap)) return "planning issue";
  if ((issue.body ?? "").includes(PROCESSED_MARKER)) return "already processed";
  return null;
}

export function buildSubmission(issue) {
  const body = issue.body ?? "";
  const email = parseEmailHeader(body);
  const form = email.isEmail ? null : parseForm(body);
  return {
    source: email.isEmail ? "email" : form ? "form" : "freeform",
    submitter: email.submitter ?? form?.submitter ?? issue.user?.login ?? "unknown",
    submission: {
      number: issue.number,
      title: issue.title,
      text: form ? form.description : body,
      side: form?.side ?? null,
      type: form?.type ?? null,
    },
  };
}

export async function processIssue(issue, { gh, classifyFn, log = console.log }) {
  const skip = shouldSkip(issue);
  if (skip) {
    log(`Skipping #${issue.number}: ${skip}`);
    return { skipped: skip };
  }
  const { source, submitter, submission } = buildSubmission(issue);

  const open = await gh.listOpenIssues();
  const candidates = open
    .filter((i) => i.number !== issue.number)
    .filter((i) => !(i.labels ?? []).some((l) => [LABELS.initiative, LABELS.roadmap].includes(l.name ?? l)))
    .map((i) => ({ number: i.number, title: i.title, body: i.body ?? "", labels: (i.labels ?? []).map((l) => l.name ?? l) }));
  const titles = Object.fromEntries(candidates.map((c) => [c.number, c.title]));

  let result;
  try {
    result = await classifyFn({ submission, candidates });
  } catch (err) {
    log(`::warning::Intake agent failed on #${issue.number}: ${err.message}`);
    const labels = [LABELS.triage, LABELS.needsManualIntake];
    if (submission.side) labels.push(LABELS.side(submission.side));
    if (submission.type) labels.push(LABELS.type(submission.type));
    await gh.addLabels(issue.number, labels);
    await gh.comment(issue.number, renderFailureComment({ submitter, error: err.message }));
    return { failed: err.message };
  }

  // The submitter's own choice wins; disagreement is surfaced in triage_note.
  if (submission.side) result.side = submission.side;
  if (submission.type) result.type = submission.type;

  const labels = [LABELS.triage, LABELS.side(result.side), LABELS.type(result.type)];
  if (result.duplicates.length) labels.push(LABELS.possibleDuplicate);
  await gh.addLabels(issue.number, labels);

  if (source === "email") {
    await gh.updateIssue(issue.number, {
      title: result.title || issue.title,
      body: renderEmailBody({ result, submitter, originalBody: issue.body ?? "" }),
    });
  }
  await gh.comment(issue.number, renderComment({ result, submitter, titles }));
  log(`Processed #${issue.number} (${source}): side=${result.side} type=${result.type} duplicates=${result.duplicates.map((d) => d.number).join(",") || "none"}`);
  return { result, labels };
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const gh = makeGitHub({ token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY });
  const model = process.env.INTAKE_MODEL || DEFAULT_MODEL;
  await processIssue(event.issue, {
    gh,
    classifyFn: (args) => classify({ ...args, model }),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
