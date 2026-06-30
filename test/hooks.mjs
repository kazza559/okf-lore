// Unit tests for the capture hooks' pure helpers + the shared .okf reader.
// Runs without a build (imports the .mjs hook modules directly).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  scanTranscript,
  shouldNudge,
  RESEARCH_THRESHOLD,
} from "../hooks/lib.mjs";
import { collectConcepts } from "../hooks/okf.mjs";

const results = [];
const check = (name, cond, detail = "") =>
  results.push({ name, ok: !!cond, detail });

const root = mkdtempSync(join(tmpdir(), "okf-hooks-"));
const tu = (name) => ({ type: "tool_use", name });
function transcript(name, lines) {
  const p = join(root, name);
  writeFileSync(
    p,
    lines.map((c) => JSON.stringify({ message: { content: c } })).join("\n"),
  );
  return p;
}

// --- scanTranscript ---
const tResearch = transcript(
  "research.jsonl",
  Array.from({ length: RESEARCH_THRESHOLD }, () => [
    tu("mcp__internal__search"),
  ]),
);
let s = await scanTranscript(tResearch);
check(
  "research-heavy detected",
  s.researchHeavy === true && s.researchCount === RESEARCH_THRESHOLD,
);
check(
  "research has no edit/no write",
  s.editedCode === false && s.wroteKnowledge === false,
);

s = await scanTranscript(
  transcript(
    "okfreads.jsonl",
    Array.from({ length: 6 }, () => [tu("mcp__okf-lore__okf_get_concept")]),
  ),
);
check(
  "okf-lore reads excluded from research",
  s.researchHeavy === false && s.researchCount === 0,
);

s = await scanTranscript(
  transcript("edit.jsonl", [[tu("Edit")], [tu("mcp__okf-lore__okf_write")]]),
);
check(
  "edit + write detected",
  s.editedCode === true && s.wroteKnowledge === true,
);

check(
  "scanTranscript null on missing file",
  (await scanTranscript("nope")) === null,
);

// --- shouldNudge truth table ---
check(
  "nudge: research, unrecorded",
  shouldNudge({
    editedCode: false,
    researchHeavy: true,
    wroteKnowledge: false,
  }) === true,
);
check(
  "nudge: edited, unrecorded",
  shouldNudge({
    editedCode: true,
    researchHeavy: false,
    wroteKnowledge: false,
  }) === true,
);
check(
  "no nudge: already written",
  shouldNudge({
    editedCode: true,
    researchHeavy: true,
    wroteKnowledge: true,
  }) === false,
);
check(
  "no nudge: nothing happened",
  shouldNudge({
    editedCode: false,
    researchHeavy: false,
    wroteKnowledge: false,
  }) === false,
);
check("no nudge: null scan", shouldNudge(null) === false);

// --- collectConcepts: block-scalar description (regression for the router bug) ---
const okf = join(root, ".okf");
mkdirSync(join(okf, "decisions"), { recursive: true });
writeFileSync(join(okf, "index.md"), "# Index\n"); // reserved → must be skipped
writeFileSync(
  join(okf, "decisions", "folded.md"),
  `---
type: Architecture Decision
title: Folded desc
description: >-
  This description spans
  two folded lines.
---
body
`,
);
writeFileSync(
  join(okf, "decisions", "plain.md"),
  `---
type: Service
title: Plain
description: one line
---
body
`,
);
const concepts = await collectConcepts(okf);
check(
  "collectConcepts skips reserved index.md",
  concepts.every((c) => c.rel !== "index.md"),
);
const folded = concepts.find((c) => c.rel === "decisions/folded.md");
check(
  "folded scalar parsed (not '>-')",
  folded &&
    folded.fm.description === "This description spans two folded lines.",
  folded ? JSON.stringify(folded.fm.description) : "missing",
);
const plain = concepts.find((c) => c.rel === "decisions/plain.md");
check("plain description parsed", plain && plain.fm.description === "one line");

rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const r of results) {
  const tag = r.ok ? "PASS" : "FAIL";
  if (!r.ok) failed++;
  console.log(`[${tag}] ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} passed (hooks)`);
process.exit(failed === 0 ? 0 : 1);
