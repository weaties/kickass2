// Transition log on Cloudflare D1. makeMemoryStore is the same interface for tests.

export function makeD1Store(db) {
  return {
    async logTransition(t) {
      await db
        .prepare("INSERT INTO transitions (item_id, issue_number, title, from_status, to_status, actor, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(t.itemId, t.issueNumber ?? null, t.title ?? null, t.from ?? null, t.to, t.actor ?? null, t.at)
        .run();
    },
    async lastStatus(itemId) {
      const row = await db.prepare("SELECT to_status FROM transitions WHERE item_id = ? ORDER BY at DESC, id DESC LIMIT 1").bind(itemId).first();
      return row?.to_status ?? null;
    },
    async transitionsSince(sinceIso) {
      const { results } = await db.prepare("SELECT * FROM transitions WHERE at >= ? ORDER BY at, id").bind(sinceIso).all();
      return results;
    },
    async allTransitions() {
      const { results } = await db.prepare("SELECT * FROM transitions ORDER BY at, id").all();
      return results;
    },
  };
}

export function makeMemoryStore() {
  const rows = [];
  const toRow = (t) => ({ item_id: t.itemId, issue_number: t.issueNumber ?? null, title: t.title ?? null, from_status: t.from ?? null, to_status: t.to, actor: t.actor ?? null, at: t.at });
  return {
    rows,
    async logTransition(t) { rows.push(toRow(t)); },
    async lastStatus(itemId) { return rows.filter((r) => r.item_id === itemId).at(-1)?.to_status ?? null; },
    async transitionsSince(sinceIso) { return rows.filter((r) => r.at >= sinceIso); },
    async allTransitions() { return [...rows]; },
  };
}
