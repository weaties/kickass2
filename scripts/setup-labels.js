// One-time: create or update intake labels in the tracker repo.
//   GITHUB_TOKEN=... TRACKER_REPO=owner/repo node scripts/setup-labels.js
import { LABEL_DEFS } from "../intake/shared/fields.js";

const { GITHUB_TOKEN: token, TRACKER_REPO: repo } = process.env;
if (!token || !repo) throw new Error("Set GITHUB_TOKEN and TRACKER_REPO");
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json",
};
for (const label of LABEL_DEFS) {
  const res = await fetch(`https://api.github.com/repos/${repo}/labels/${encodeURIComponent(label.name)}`, {
    method: "PATCH", headers, body: JSON.stringify(label),
  });
  if (res.status === 404) {
    const created = await fetch(`https://api.github.com/repos/${repo}/labels`, { method: "POST", headers, body: JSON.stringify(label) });
    if (!created.ok) throw new Error(`Create ${label.name}: ${created.status} ${await created.text()}`);
    console.log(`created ${label.name}`);
  } else if (!res.ok) {
    throw new Error(`Update ${label.name}: ${res.status} ${await res.text()}`);
  } else {
    console.log(`updated ${label.name}`);
  }
}
