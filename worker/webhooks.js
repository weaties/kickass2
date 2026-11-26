// GitHub organization-webhook handlers for the board. All I/O comes in through `deps`,
// so the rules are tested without GitHub or Cloudflare.
//
// deps: { config, gh, project, store, mailer, allowlist, now: () => Date, log }

import { LABELS, PROJECT_FIELDS as F } from "../lib/fields.js";
import { isBackward, isBot, hasRole, readinessProblems, acceptanceProblems, isPlanningIssue, stage, linkedItemNumbers, PR_MOVES, today } from "../lib/board.js";
import { parseEmailHeader } from "../intake/triage-bot/form.js";
import { emailForName } from "./email.js";

export async function handleEvent(event, payload, deps) {
  const { config } = deps;
  const repo = payload.repository?.full_name;
  switch (event) {
    case "issues":
      if (repo !== config.trackerRepo) return "ignored: not tracker repo";
      if (payload.action === "opened") return onIssueOpened(payload.issue, deps);
      if (payload.action === "labeled" && payload.label?.name === LABELS.needsInfo) return onNeedsInfo(payload.issue, payload.sender?.login, deps);
      if (payload.action === "closed") return onIssueClosed(payload.issue, deps);
      return "ignored";
    case "issue_comment":
      if (repo !== config.trackerRepo || payload.action !== "created") return "ignored";
      return onComment(payload, deps);
    case "projects_v2_item": {
      const { projectId } = await deps.project.load();
      if (payload.projects_v2_item?.project_node_id !== projectId) return "ignored: other project";
      if (payload.action === "edited" && payload.changes?.field_value?.field_name === F.status) return onStatusChanged(payload, deps);
      if (payload.action === "edited" && payload.changes?.field_value?.field_name === F.quarter) return onQuarterChanged(payload, deps);
      if (payload.action === "reordered") return onReordered(payload, deps);
      return "ignored";
    }
    case "pull_request": {
      const pr = payload.pull_request;
      if (["opened", "reopened", "ready_for_review"].includes(payload.action) && !pr.draft) return onPr("opened", pr.body, deps);
      if (payload.action === "closed" && pr.merged) return onPr("merged", pr.body, deps);
      return "ignored";
    }
    case "check_suite": {
      if (payload.action !== "completed") return "ignored";
      const results = [];
      for (const pr of payload.check_suite?.pull_requests ?? []) {
        const info = await deps.project.prChecksState(repo, pr.number);
        if (info.state === "SUCCESS" && !info.isDraft) results.push(await onPr("checksPassed", info.body, deps));
      }
      return results.join("; ") || "no passing PRs";
    }
    default:
      return "ignored";
  }
}

async function onIssueOpened(issue, { project }) {
  const labels = (issue.labels ?? []).map((l) => l.name ?? l);
  if (labels.includes(LABELS.roadmap)) return "ignored: roadmap issue";
  const itemId = await project.addIssue(issue.node_id);
  // Initiatives live on the Project (for the Quarter field) but not in a board stage.
  if (labels.includes(LABELS.initiative)) return `added initiative #${issue.number}`;
  await project.setSingleSelect(itemId, F.status, "Triage");
  return `added #${issue.number} to Triage`;
}

/** Declined or merged items leave the board; completed ones stay in Production. */
async function onIssueClosed(issue, { config, project }) {
  if (issue.state_reason === "completed") return "ignored: completed";
  const item = await project.findItemByIssue(config.trackerRepo, issue.number);
  if (!item) return "ignored: not on board";
  await project.archiveItem(item.itemId);
  return `archived #${issue.number} (${issue.state_reason})`;
}

async function onQuarterChanged(payload, { config, gh, project }) {
  const actor = payload.sender?.login;
  if (isBot(config, actor) || hasRole(config, "coo", actor)) return "ignored: roadmap owner";
  const item = await project.getItem(payload.projects_v2_item.node_id);
  if (!item?.number) return "ignored";
  const owners = (config.people?.coo ?? []).map((l) => `@${l}`).join(" ");
  const to = payload.changes.field_value.to?.name ?? "none";
  await gh.comment(item.number, `FYI ${owners}: @${actor} changed this initiative's quarter to **${to}**. The COO/TPM owns the roadmap.`);
  return "quarter change flagged";
}

async function onStatusChanged(payload, deps) {
  const { config, gh, project, store, now, log } = deps;
  const itemId = payload.projects_v2_item.node_id;
  const actor = payload.sender?.login;
  const change = payload.changes.field_value;
  const to = change.to?.name ?? null;
  if (!to) return "status cleared";
  const from = change.from?.name ?? (await store.lastStatus(itemId));
  const item = await project.getItem(itemId);
  const at = now().toISOString();

  await store.logTransition({ itemId, issueNumber: item?.number, title: item?.title, from, to, actor, at });
  await project.setDate(itemId, F.stageSince, today(now()));

  // Only issues in the tracker repo get rule checks (drafts and PR cards are just logged).
  if (!item?.number || item.repo !== config.trackerRepo || isPlanningIssue(item.labels)) return `logged ${from} -> ${to}`;
  const n = item.number;
  const backward = isBackward(config, from, to);
  const notes = [`logged ${from} -> ${to}`];

  if (!backward && item.labels.includes(LABELS.sentBack)) {
    await gh.removeLabel(n, LABELS.sentBack);
    await gh.removeLabel(n, LABELS.needsBackwardNote);
  }

  // Done = Production: close as completed so initiative progress bars count it; reopen on rollback.
  if (to === "Production" && item.state !== "CLOSED" && (isBot(config, actor) || hasRole(config, "po", actor))) {
    await gh.updateIssue(n, { state: "closed", state_reason: "completed" });
  }
  if (from === "Production" && to !== "Production" && item.state === "CLOSED") {
    await gh.updateIssue(n, { state: "open" });
  }

  if (!isBot(config, actor)) {
    // Triage -> Backlog: triage fields filled in.
    if (from === "Triage" && to !== "Triage" && !backward) {
      const problems = acceptanceProblems(item);
      if (problems.length) {
        await project.setSingleSelect(itemId, F.status, "Triage");
        await gh.comment(n, [`@${actor} triage isn't complete yet, so I moved this back to **Triage**:`, "", ...problems.map((p) => `- ${p}`)].join("\n"));
        return `${notes[0]}; reverted (triage incomplete)`;
      }
    }

    // Definition of Ready gate.
    if (to === "Ready" && !backward) {
      const problems = readinessProblems(item);
      if (problems.length) {
        if (from) await project.setSingleSelect(itemId, F.status, from);
        await gh.comment(n, [`@${actor} this item isn't ready yet, so I moved it back to **${from ?? "its previous stage"}**:`, "", ...problems.map((p) => `- ${p}`)].join("\n"));
        return `${notes[0]}; reverted (not ready)`;
      }
    }

    // Only the PO promotes to Production.
    if (to === "Production") {
      if (!hasRole(config, "po", actor)) {
        if (from) await project.setSingleSelect(itemId, F.status, from);
        await gh.comment(n, `@${actor} only the PO can approve promotion to Production, so I moved this back to **${from}**.`);
        return `${notes[0]}; reverted (not PO)`;
      }
      await gh.comment(n, `✅ Accepted by @${actor} and approved for production.`);
      if (config.promotion?.dispatchRepo) {
        await gh.rest("POST", `/repos/${config.promotion.dispatchRepo}/dispatches`, {
          event_type: "promote-to-production",
          client_payload: { item: n, title: item.title, approved_by: actor },
        });
        notes.push("dispatched promotion");
      }
    }

    // Backward moves require a note.
    if (backward) {
      await gh.addLabels(n, [LABELS.sentBack]);
      if (!(await recentNoteBy(gh, n, actor, now(), config.backwardNoteGraceMinutes ?? 30))) {
        await gh.addLabels(n, [LABELS.needsBackwardNote]);
        await gh.comment(n, `@${actor} moved this back from **${from}** to **${to}**. A note is required for backward moves: please reply here with what needs to change.`);
        notes.push("asked for backward note");
      }
    }
  }

  // WIP limit warning (visual column limits in GitHub don't block anything).
  const s = stage(config, to);
  if (Number.isFinite(s?.wip)) {
    const counts = await project.countByStatus();
    if ((counts[to] ?? 0) > s.wip) {
      const extra = s.blocksNewWork ? " Agents won't start new work until it drops back to the limit." : "";
      await gh.comment(n, `⚠️ **${to}** is over its WIP limit (${counts[to]}/${s.wip}).${extra}`);
      notes.push("over WIP");
    }
  }
  log?.(notes.join("; "));
  return notes.join("; ");
}

async function recentNoteBy(gh, number, login, now, graceMinutes) {
  const since = now.getTime() - graceMinutes * 60_000;
  const comments = await gh.listComments(number);
  return comments.some((c) => c.user?.login === login && Date.parse(c.created_at) >= since);
}

async function onComment(payload, { config, gh }) {
  const login = payload.comment?.user?.login;
  if (isBot(config, login)) return "ignored: bot";
  const labels = (payload.issue?.labels ?? []).map((l) => l.name);
  if (labels.includes(LABELS.needsBackwardNote)) {
    await gh.removeLabel(payload.issue.number, LABELS.needsBackwardNote);
    return "backward note received";
  }
  return "ignored";
}

async function onReordered(payload, { config, gh, project }) {
  const actor = payload.sender?.login;
  if (isBot(config, actor) || hasRole(config, "coo", actor)) return "ignored: ranking owner";
  const item = await project.getItem(payload.projects_v2_item.node_id);
  if (item?.status !== "Backlog" || item.repo !== config.trackerRepo) return "ignored: not backlog";
  const owners = (config.people?.coo ?? []).map((l) => `@${l}`).join(" ");
  await gh.comment(item.number, `FYI ${owners}: @${actor} changed this item's position in the Backlog ranking. The COO/TPM owns the ranking.`);
  return "ranking change flagged";
}

async function onPr(kind, prBody, { config, project }) {
  const move = PR_MOVES[kind];
  const moved = [];
  for (const n of linkedItemNumbers(prBody)) {
    const item = await project.findItemByIssue(config.trackerRepo, n);
    if (item && move.from.includes(item.status)) {
      await project.setSingleSelect(item.itemId, F.status, move.to);
      moved.push(`#${n} -> ${move.to}`);
    }
  }
  return moved.join(", ") || `no items to move (${kind})`;
}

async function onNeedsInfo(issue, sender, { config, gh, mailer, allowlist }) {
  const { submitter, isEmail } = parseEmailHeader(issue.body);
  if (!isEmail) return "ignored: not an email submission (GitHub notifies the author)";
  const to = emailForName(allowlist, submitter);
  if (!to) {
    await gh.comment(issue.number, `Couldn't email the question: no address on file for "${submitter}".`);
    return "no address";
  }
  const comments = await gh.listComments(issue.number);
  const question = comments.filter((c) => !isBot(config, c.user?.login)).at(-1);
  if (!question) {
    await gh.comment(issue.number, `@${sender} add your question as a comment first, then apply \`${LABELS.needsInfo}\` again.`);
    return "no question";
  }
  await mailer.send({
    to,
    subject: `[#${issue.number}] Question about: ${issue.title}`,
    text: [
      `Hi ${submitter.split(/[\s(]/)[0]},`,
      "",
      `We have a question about your submission "${issue.title}":`,
      "",
      question.body,
      "",
      "Just reply to this email. Your answer will be added to the item.",
      "",
      "— Intake bot",
    ].join("\n"),
  });
  await gh.comment(issue.number, `📧 Question emailed to ${submitter}. Their reply will appear here.`);
  return "question emailed";
}
