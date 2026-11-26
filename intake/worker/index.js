// Cloudflare Email Worker: email -> Triage issue -> confirmation reply.
// Structuring and duplicate detection happen afterwards in the GitHub Action
// (intake/triage-bot), so every source (email, GitHub form, agents) shares one path.
//
// Env (set with `wrangler secret put`):
//   GITHUB_TOKEN  fine-grained PAT, Issues: read/write on TRACKER_REPO
//   ALLOWLIST     JSON {"email": "Display name", ...}
// Vars (wrangler.toml): TRACKER_REPO, INTAKE_ADDRESS

import { EmailMessage } from "cloudflare:email";
import PostalMime from "postal-mime";
import { createMimeMessage } from "mimetext";
import { parseAllowlist, lookupSubmitter, buildIssue, confirmationText } from "./email.js";
import { createIssue } from "./github.js";

export default {
  async email(message, env) {
    const allowlist = parseAllowlist(env.ALLOWLIST);
    const submitterName = lookupSubmitter(allowlist, message.from);
    if (!submitterName) {
      // SMTP-level rejection: no backscatter, nothing lands in Triage.
      message.setReject("This address only accepts submissions from registered team members.");
      return;
    }

    const parsed = await PostalMime.parse(message.raw);
    const issue = buildIssue({
      submitterName,
      subject: parsed.subject,
      text: parsed.text ?? stripHtml(parsed.html),
      receivedAt: new Date().toISOString(),
      attachmentCount: parsed.attachments?.length ?? 0,
    });

    const created = await createIssue({ token: env.GITHUB_TOKEN, repo: env.TRACKER_REPO, ...issue });

    const reply = createMimeMessage();
    const originalId = message.headers.get("Message-ID");
    if (originalId) {
      reply.setHeader("In-Reply-To", originalId);
      reply.setHeader("References", originalId);
    }
    reply.setSender({ name: "Product intake", addr: env.INTAKE_ADDRESS });
    reply.setRecipient(message.from);
    reply.setSubject(`Re: ${parsed.subject ?? issue.title}`);
    reply.addMessage({
      contentType: "text/plain",
      data: confirmationText({ submitterName, issueNumber: created.number, title: issue.title }),
    });
    await message.reply(new EmailMessage(env.INTAKE_ADDRESS, message.from, reply.asRaw()));
  },
};

function stripHtml(html) {
  return (html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
