// Minimal GitHub REST + GraphQL client on fetch (works in Node 20+ and Cloudflare Workers).

export function makeGitHub({ token, repo, fetchImpl = (...a) => fetch(...a), userAgent = "pm-system" }) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": userAgent,
  };

  async function rest(method, path, body) {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json();
  }

  async function graphql(query, variables = {}) {
    const res = await fetchImpl("https://api.github.com/graphql", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json();
    if (!res.ok || json.errors) throw new Error(`GitHub GraphQL failed: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
    return json.data;
  }

  const r = `/repos/${repo}`;
  return {
    repo,
    rest,
    graphql,
    async listOpenIssues({ maxPages = 10 } = {}) {
      const out = [];
      for (let page = 1; page <= maxPages; page++) {
        const batch = await rest("GET", `${r}/issues?state=open&per_page=100&page=${page}`);
        out.push(...batch.filter((i) => !i.pull_request));
        if (batch.length < 100) break;
      }
      return out;
    },
    getIssue: (number) => rest("GET", `${r}/issues/${number}`),
    createIssue: ({ title, body, labels }) => rest("POST", `${r}/issues`, { title, body, labels }),
    updateIssue: (number, fields) => rest("PATCH", `${r}/issues/${number}`, fields),
    addLabels: (number, labels) => rest("POST", `${r}/issues/${number}/labels`, { labels }),
    async removeLabel(number, label) {
      try {
        await rest("DELETE", `${r}/issues/${number}/labels/${encodeURIComponent(label)}`);
      } catch (e) {
        if (!String(e.message).includes(" 404 ")) throw e;
      }
    },
    comment: (number, body) => rest("POST", `${r}/issues/${number}/comments`, { body }),
    listComments: (number) => rest("GET", `${r}/issues/${number}/comments?per_page=100`),
    async getFile(path, ref) {
      const f = await rest("GET", `${r}/contents/${path}${ref ? `?ref=${ref}` : ""}`);
      const bin = atob(f.content.replace(/\n/g, ""));
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    },
  };
}
