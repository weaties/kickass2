// GitHub Projects (v2) operations over GraphQL. Field and option IDs are looked up by name
// and cached, so renaming a stage only requires editing board/config.json to match.

const FIELDS_QUERY = `query($owner: String!, $number: Int!) {
  organization(login: $owner) { projectV2(number: $number) {
    id
    fields(first: 50) { nodes {
      ... on ProjectV2FieldCommon { id name dataType }
      ... on ProjectV2SingleSelectField { options { id name } }
    } }
  } }
}`;

const ITEM_FIELDS = `
  id
  project { id }
  fieldValues(first: 30) { nodes {
    ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
    ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name } } }
    ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2FieldCommon { name } } }
    ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name } } }
  } }
  content { ... on Issue {
    number title body state stateReason
    repository { nameWithOwner }
    labels(first: 30) { nodes { name } }
    parent { number }
  } }`;

function flattenItem(node) {
  if (!node) return null;
  const fields = {};
  for (const v of node.fieldValues?.nodes ?? []) {
    const name = v?.field?.name;
    if (name) fields[name] = v.name ?? v.date ?? v.text ?? v.number ?? null;
  }
  const c = node.content ?? {};
  return {
    itemId: node.id,
    projectId: node.project?.id,
    fields,
    status: fields.Status ?? null,
    number: c.number,
    title: c.title,
    body: c.body ?? "",
    state: c.state,
    stateReason: c.stateReason ?? null,
    repo: c.repository?.nameWithOwner,
    labels: (c.labels?.nodes ?? []).map((l) => l.name),
    hasParent: !!c.parent,
  };
}

export function makeProject({ gh, owner, number }) {
  let meta = null;

  async function load() {
    if (meta) return meta;
    const data = await gh.graphql(FIELDS_QUERY, { owner, number });
    const p = data.organization?.projectV2;
    if (!p) throw new Error(`Project ${owner}#${number} not found`);
    const fields = {};
    for (const f of p.fields.nodes) {
      if (!f?.name) continue;
      fields[f.name] = { id: f.id, dataType: f.dataType, options: Object.fromEntries((f.options ?? []).map((o) => [o.name, o.id])) };
    }
    meta = { projectId: p.id, fields };
    return meta;
  }

  function field(m, name) {
    const f = m.fields[name];
    if (!f) throw new Error(`Project field "${name}" not found (run scripts/setup-project.js)`);
    return f;
  }

  async function setValue(itemId, fieldName, value) {
    const m = await load();
    await gh.graphql(
      `mutation($p: ID!, $i: ID!, $f: ID!, $v: ProjectV2FieldValue!) {
        updateProjectV2ItemFieldValue(input: {projectId: $p, itemId: $i, fieldId: $f, value: $v}) { projectV2Item { id } }
      }`,
      { p: m.projectId, i: itemId, f: field(m, fieldName).id, v: value },
    );
  }

  return {
    load,

    async setSingleSelect(itemId, fieldName, optionName) {
      const m = await load();
      const optionId = field(m, fieldName).options[optionName];
      if (!optionId) throw new Error(`Option "${optionName}" not found on field "${fieldName}"`);
      await setValue(itemId, fieldName, { singleSelectOptionId: optionId });
    },

    setDate: (itemId, fieldName, date) => setValue(itemId, fieldName, { date }),

    async addIssue(issueNodeId) {
      const m = await load();
      const data = await gh.graphql(
        `mutation($p: ID!, $c: ID!) { addProjectV2ItemById(input: {projectId: $p, contentId: $c}) { item { id } } }`,
        { p: m.projectId, c: issueNodeId },
      );
      return data.addProjectV2ItemById.item.id;
    },

    async getItem(itemId) {
      const data = await gh.graphql(`query($id: ID!) { node(id: $id) { ... on ProjectV2Item { ${ITEM_FIELDS} } } }`, { id: itemId });
      return flattenItem(data.node);
    },

    /** Find this project's item for an issue in the tracker repo. */
    async findItemByIssue(repoFullName, issueNumber) {
      const m = await load();
      const [o, n] = repoFullName.split("/");
      const data = await gh.graphql(
        `query($o: String!, $n: String!, $num: Int!) { repository(owner: $o, name: $n) { issue(number: $num) {
          projectItems(first: 20) { nodes { ${ITEM_FIELDS} } } } } }`,
        { o, n, num: issueNumber },
      );
      const nodes = data.repository?.issue?.projectItems?.nodes ?? [];
      return flattenItem(nodes.find((x) => x.project?.id === m.projectId));
    },

    /** Items per Status (archived items excluded; closed items only remain in Production). */
    async countByStatus() {
      const m = await load();
      const counts = {};
      let after = null;
      do {
        const data = await gh.graphql(
          `query($p: ID!, $after: String) { node(id: $p) { ... on ProjectV2 {
            items(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes {
              isArchived
              fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
            } } } } }`,
          { p: m.projectId, after },
        );
        const items = data.node.items;
        for (const it of items.nodes) {
          if (it.isArchived) continue;
          const s = it.fieldValueByName?.name;
          if (s) counts[s] = (counts[s] ?? 0) + 1;
        }
        after = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : null;
      } while (after);
      return counts;
    },

    /** All non-archived items with fields, labels and sub-issues (for the roadmap and reports). */
    async listItems() {
      const m = await load();
      const out = [];
      let after = null;
      do {
        const data = await gh.graphql(
          `query($p: ID!, $after: String) { node(id: $p) { ... on ProjectV2 {
            items(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes {
              isArchived
              ${ITEM_FIELDS}
              content { ... on Issue { subIssues(first: 50) { nodes { number title state stateReason } } } }
            } } } } }`,
          { p: m.projectId, after },
        );
        const items = data.node.items;
        for (const node of items.nodes) {
          if (node.isArchived) continue;
          const flat = flattenItem(node);
          flat.subIssues = node.content?.subIssues?.nodes ?? [];
          out.push(flat);
        }
        after = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : null;
      } while (after);
      return out;
    },

    async archiveItem(itemId) {
      const m = await load();
      await gh.graphql(
        `mutation($p: ID!, $i: ID!) { archiveProjectV2Item(input: {projectId: $p, itemId: $i}) { item { id } } }`,
        { p: m.projectId, i: itemId },
      );
    },

    /** Combined CI state of a PR's head commit: SUCCESS, FAILURE, PENDING, ERROR, EXPECTED or null. */
    async prChecksState(repoFullName, prNumber) {
      const [o, n] = repoFullName.split("/");
      const data = await gh.graphql(
        `query($o: String!, $n: String!, $num: Int!) { repository(owner: $o, name: $n) { pullRequest(number: $num) {
          body merged isDraft commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } }`,
        { o, n, num: prNumber },
      );
      const pr = data.repository?.pullRequest;
      return { body: pr?.body ?? "", isDraft: pr?.isDraft, state: pr?.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null };
    },
  };
}
