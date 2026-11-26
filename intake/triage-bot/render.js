// Render the structured issue body (email items) and the bot's acknowledgment comment.

export const PROCESSED_MARKER = "<!-- intake:processed -->";

export function renderEmailBody({ result, submitter, originalBody }) {
  return [
    result.description,
    "",
    `**Side:** ${result.side} · **Type:** ${result.type} · **Submitter:** ${submitter} (email)`,
    "",
    "<details><summary>Original submission</summary>",
    "",
    originalBody,
    "",
    "</details>",
    "",
    PROCESSED_MARKER,
  ].join("\n");
}

export function renderComment({ result, submitter, titles = {} }) {
  const lines = [
    `Thanks${submitter ? `, ${submitter}` : ""}, we've got it. This item is now in **Triage**.`,
    "",
    `Intake agent read it as **side: ${result.side}**, **type: ${result.type}**.`,
  ];
  if (result.duplicates.length) {
    lines.push(
      "",
      "**Possible duplicates.** Nothing has been merged; the COO/TPM decides.",
      ...result.duplicates.map(
        (d) => `- #${d.number}${titles[d.number] ? ` ${titles[d.number]}` : ""}: **${d.confidence}**, ${d.reason}`,
      ),
    );
    if (result.merge_suggestion) lines.push("", `**Suggested merge:** ${result.merge_suggestion}`);
  }
  if (result.triage_note) lines.push("", `**Note for triage:** ${result.triage_note}`);
  lines.push("", PROCESSED_MARKER);
  return lines.join("\n");
}

export function renderFailureComment({ submitter, error }) {
  return [
    `Thanks${submitter ? `, ${submitter}` : ""}, we've got it. This item is now in **Triage**.`,
    "",
    `The intake agent could not structure it automatically (${error}), so it is labelled \`needs-manual-intake\` for the COO/TPM.`,
    "",
    PROCESSED_MARKER,
  ].join("\n");
}
