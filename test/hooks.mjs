// Unit tests for the capture hooks' pure helpers + the shared .okf reader.
// Runs without a build (imports the .mjs hook modules directly).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  scanTranscript,
  shouldNudge,
  RESEARCH_THRESHOLD,
  EXTERNAL_WEIGHT,
  EDIT_THRESHOLD,
} from "../hooks/lib.mjs";
import { collectConcepts } from "../hooks/okf.mjs";

const results = [];
const check = (name, cond, detail = "") =>
  results.push({ name, ok: !!cond, detail });

const root = mkdtempSync(join(tmpdir(), "okf-hooks-"));
const tu = (name, input) => ({ type: "tool_use", name, ...(input && { input }) });
function transcript(name, lines) {
  const p = join(root, name);
  writeFileSync(
    p,
    lines.map((c) => JSON.stringify({ message: { content: c } })).join("\n"),
  );
  return p;
}

// --- scanTranscript: distinct-source scoring ---
const externalNeeded = Math.ceil(RESEARCH_THRESHOLD / EXTERNAL_WEIGHT);
const tResearch = transcript(
  "research.jsonl",
  Array.from({ length: externalNeeded }, (_, i) => [
    tu("mcp__internal__search", { query: `topic-${i}` }),
  ]),
);
let s = await scanTranscript(tResearch);
check(
  "distinct external sources reach research-heavy",
  s.researchHeavy === true &&
    s.researchScore === externalNeeded * EXTERNAL_WEIGHT,
  `score=${s.researchScore}`,
);
check(
  "research has no edit/no write",
  s.editedCode === false && s.wroteKnowledge === false,
);

s = await scanTranscript(
  transcript(
    "repeats.jsonl",
    Array.from({ length: 30 }, () => [
      tu("Read", { file_path: "/repo/same.ts" }),
    ]),
  ),
);
check(
  "re-reading one file dedupes to score 1",
  s.researchHeavy === false && s.researchScore === 1,
  `score=${s.researchScore}`,
);

s = await scanTranscript(
  transcript(
    "local.jsonl",
    Array.from({ length: RESEARCH_THRESHOLD }, (_, i) => [
      tu("Read", { file_path: `/repo/f${i}.ts` }),
    ]),
  ),
);
check(
  "many distinct local reads reach research-heavy",
  s.researchHeavy === true && s.researchScore === RESEARCH_THRESHOLD,
);

s = await scanTranscript(
  transcript(
    "local-under.jsonl",
    Array.from({ length: RESEARCH_THRESHOLD - 1 }, (_, i) => [
      tu("Read", { file_path: `/repo/f${i}.ts` }),
    ]),
  ),
);
check("just under the threshold is not heavy", s.researchHeavy === false);

s = await scanTranscript(
  transcript(
    "okfreads.jsonl",
    Array.from({ length: 6 }, (_, i) => [
      tu("mcp__okf-lore__okf_get_concept", { path: `c${i}.md` }),
    ]),
  ),
);
check(
  "okf-lore reads excluded from research but mark readCatalog",
  s.researchHeavy === false && s.researchScore === 0 && s.readCatalog === true,
);

s = await scanTranscript(
  transcript("edit-one.jsonl", [[tu("Edit", { file_path: "/repo/a.ts" })]]),
);
check(
  "a single-file edit does not trigger",
  s.editedCode === false && s.editedFileCount === 1,
);

s = await scanTranscript(
  transcript("edit.jsonl", [
    [tu("Edit", { file_path: "/repo/a.ts" })],
    [tu("Write", { file_path: "/repo/b.ts" })],
    [tu("mcp__okf-lore__okf_write", { path: "x.md" })],
  ]),
);
check(
  `${EDIT_THRESHOLD} distinct edited files + write detected`,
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

// --- pre-tool-use read gate (spawns the real hook script) ---
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const gateDir = join(root, "gate-project");
mkdirSync(join(gateDir, ".okf", "services"), { recursive: true });
writeFileSync(
  join(gateDir, ".okf", "services", "svc.md"),
  `---\ntype: Service\ntitle: The Service\nresource: src/svc.ts\nprovenance: x\n---\nbody\n`,
);
const emptyT = transcript("gate-empty.jsonl", []);
const readT = transcript("gate-read.jsonl", [
  [tu("mcp__okf-lore__okf_search_concepts", { query: "svc" })],
]);

const hookScript = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "hooks",
  "pre-tool-use.mjs",
);
async function runGate(payload) {
  return execFileSync(process.execPath, [hookScript], {
    env: { ...process.env, CLAUDE_PROJECT_DIR: gateDir },
    input: JSON.stringify(payload),
    encoding: "utf8",
  }).trim();
}

const editDocumented = (session, transcriptPath) => ({
  tool_name: "Edit",
  tool_input: { file_path: join(gateDir, "src", "svc.ts") },
  transcript_path: transcriptPath,
  session_id: session,
});

let out = await runGate(editDocumented(`s1-${Date.now()}`, emptyT));
check(
  "gate denies documented edit without catalog read",
  out.includes('"permissionDecision":"deny"') && out.includes("services/svc.md"),
  out.slice(0, 120),
);

const s2 = `s2-${Date.now()}`;
out = await runGate(editDocumented(s2, emptyT));
const again = await runGate(editDocumented(s2, emptyT));
check("gate fires at most once per session", out.includes("deny") && again === "");

out = await runGate(editDocumented(`s3-${Date.now()}`, readT));
check("gate passes when the catalog was read this session", out === "");

out = await runGate({
  tool_name: "Edit",
  tool_input: { file_path: join(gateDir, "src", "other.ts") },
  transcript_path: emptyT,
  session_id: `s4-${Date.now()}`,
});
check("gate ignores undocumented files", out === "");

out = await runGate({
  tool_name: "Read",
  tool_input: { file_path: join(gateDir, "src", "svc.ts") },
  transcript_path: emptyT,
  session_id: `s5-${Date.now()}`,
});
check("gate ignores non-edit tools", out === "");

rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const r of results) {
  const tag = r.ok ? "PASS" : "FAIL";
  if (!r.ok) failed++;
  console.log(`[${tag}] ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} passed (hooks)`);
process.exit(failed === 0 ? 0 : 1);
