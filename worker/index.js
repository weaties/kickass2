// Cloudflare Worker:
//   email()  - intake: email -> Triage issue + confirmation; replies to "[#N]" threads -> comment on #N
//   fetch()  - POST /github/webhook: organization webhook for board automation
//
// Secrets (`wrangler secret put`): GITHUB_TOKEN, ALLOWLIST, WEBHOOK_SECRET
// Vars (wrangler.toml): TRACKER_REPO, INTAKE_ADDRESS
// Bindings: DB (D1), SEND_EMAIL (send_email)

import { EmailMessage } from "cloudflare:email";
import PostalMime from "postal-mime";
import { createMimeMessage } from "mimetext";
import { parseAllowlist, lookupSubmitter, buildIssue, confirmationText, threadNumber, stripQuotedReply } from "./email.js";
import { makeGitHub } from "../lib/github.js";
import { makeProject } from "../lib/project.js";
import { LABELS } from "../lib/fields.js";
import { handleEvent } from "./webhooks.js";
import { makeD1Store } from "./store.js";
import { verifySignature } from "./signature.js";
import { refreshRoadmap } from "./roadmap-job.js";

let configCache = { at: 0, value: null };

async function loadConfig(gh) {
  if (configCache.value && Date.now() - configCache.at < 60_000) return configCache.value;
  const value = JSON.parse(await gh.getFile("board/config.json"));
  configCache = { at: Date.now(), value };
  return value;
}

function mimeText({ from, to, subject, text, inReplyTo }) {
  const msg = createMimeMessage();
  if (inReplyTo) {
    msg.setHeader("In-Reply-To", inReplyTo);
    msg.setHeader("References", inReplyTo);
  }
  msg.setSender({ name: "Product intake", addr: from });
  msg.setRecipient(to);
  msg.setSubject(subject);
  msg.addMessage({ contentType: "text/plain", data: text });
  return msg.asRaw();
}

export default {
  async email(message, env) {
    const allowlist = parseAllowlist(env.ALLOWLIST);
    const submitterName = lookupSubmitter(allowlist, message.from);
    if (!submitterName) {
      message.setReject("This address only accepts submissions from registered team members.");
      return;
    }
    const gh = makeGitHub({ token: env.GITHUB_TOKEN, repo: env.TRACKER_REPO });
    const parsed = await PostalMime.parse(message.raw);
    const text = parsed.text ?? stripHtml(parsed.html);
    const replyTo = (subject, body) =>
      message.reply(new EmailMessage(env.INTAKE_ADDRESS, message.from, mimeText({
        from: env.INTAKE_ADDRESS, to: message.from, subject, text: body, inReplyTo: message.headers.get("Message-ID"),
      })));

    // Reply to a question or confirmation thread: add to the existing item.
    const n = threadNumber(parsed.subject);
    if (n) {
      await gh.comment(n, `**Reply from ${submitterName} (email):**\n\n${stripQuotedReply(text).split("\n").map((l) => `> ${l}`).join("\n")}`);
      await gh.removeLabel(n, LABELS.needsInfo);
      await replyTo(`Re: ${parsed.subject}`, `Thanks, your reply has been added to item #${n}.\n\n— Intake bot (automated reply)`);
      return;
    }

    const issue = buildIssue({
      submitterName,
      subject: parsed.subject,
      text,
      receivedAt: new Date().toISOString(),
      attachmentCount: parsed.attachments?.length ?? 0,
    });
    const created = await gh.createIssue(issue);
    await replyTo(`Re: ${parsed.subject ?? issue.title} [#${created.number}]`,
      confirmationText({ submitterName, issueNumber: created.number, title: issue.title }));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/github/webhook") return new Response("not found", { status: 404 });
    const body = await request.text();
    if (!(await verifySignature(env.WEBHOOK_SECRET, body, request.headers.get("X-Hub-Signature-256")))) {
      return new Response("bad signature", { status: 401 });
    }
    const event = request.headers.get("X-GitHub-Event");
    if (event === "ping") return new Response("pong");
    const payload = JSON.parse(body);

    // Acknowledge fast (GitHub times out at 10s); do the work in the background.
    ctx.waitUntil((async () => {
      const deps = await makeDeps(env);
      try {
        const result = await handleEvent(event, payload, deps);
        console.log(`${event}.${payload.action ?? ""}: ${result}`);
      } catch (err) {
        console.error(`${event}.${payload.action ?? ""} failed:`, err);
      }
    })());
    return new Response("accepted", { status: 202 });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      const deps = await makeDeps(env);
      try {
        console.log(await refreshRoadmap(deps));
      } catch (err) {
        console.error("roadmap refresh failed:", err);
      }
    })());
  },
};

async function makeDeps(env) {
  const gh = makeGitHub({ token: env.GITHUB_TOKEN, repo: env.TRACKER_REPO });
  const config = await loadConfig(gh);
  return {
    config,
    gh,
    project: makeProject({ gh, owner: config.project.owner, number: config.project.number }),
    store: makeD1Store(env.DB),
    allowlist: parseAllowlist(env.ALLOWLIST),
    mailer: {
      send: ({ to, subject, text }) =>
        env.SEND_EMAIL.send(new EmailMessage(env.INTAKE_ADDRESS, to, mimeText({ from: env.INTAKE_ADDRESS, to, subject, text }))),
    },
    now: () => new Date(),
    log: console.log,
  };
}

function stripHtml(html) {
  return (html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
