// Minimal GitHub REST client for the Action (Node's global fetch).

export function makeGitHub({ token, repo, fetchImpl = fetch }) {
  async function call(method, path, body) {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "pm-triage-bot",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json();
  }

  return {
    async listOpenIssues({ maxPages = 10 } = {}) {
      const out = [];
      for (let page = 1; page <= maxPages; page++) {
        const batch = await call("GET", `/repos/${repo}/issues?state=open&per_page=100&page=${page}`);
        out.push(...batch.filter((i) => !i.pull_request));
        if (batch.length < 100) break;
      }
      return out;
    },
    updateIssue: (number, fields) => call("PATCH", `/repos/${repo}/issues/${number}`, fields),
    addLabels: (number, labels) => call("POST", `/repos/${repo}/issues/${number}/labels`, { labels }),
    comment: (number, body) => call("POST", `/repos/${repo}/issues/${number}/comments`, { body }),
  };
}
