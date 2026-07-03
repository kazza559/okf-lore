#!/usr/bin/env node
// PreToolUse hook: the READ gate (counterpart of the write-side hooks).
//
// Headless probes (2026-07) showed the read-side steering alone does not work:
// with the router injected and CLAUDE.md steering present, the agent edited a
// documented file with ZERO catalog reads. Descriptions steer; only a hook
// enforces. So: when an Edit/Write targets a file some concept documents via
// `resource`, and the session has not read the catalog at all, deny ONCE with
// a reason pointing at the exact concept(s) to read. The model reads them and
// re-applies the edit; the retry passes because the transcript now shows a
// catalog read. A per-session marker caps this at one deny, so a model that
// still refuses to read is never hard-blocked.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanTranscript } from "./lib.mjs";
import { collectConcepts } from "./okf.mjs";

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const okfDir = path.join(projectDir, ".okf");

let input = "";
for await (const chunk of process.stdin) input += chunk;
let data = {};
try {
  data = JSON.parse(input || "{}");
} catch {
  process.exit(0);
}

if (!/^(Edit|Write|MultiEdit)$/.test(data.tool_name || "")) process.exit(0);
const filePath =
  data.tool_input && (data.tool_input.file_path || data.tool_input.path);
if (!filePath) process.exit(0);

const editedRel = path
  .relative(projectDir, path.resolve(filePath))
  .split(path.sep)
  .join("/");
if (editedRel.startsWith("..")) process.exit(0); // outside the project
if (editedRel.startsWith(".okf/")) process.exit(0); // bundle edits are exempt

// Which ACTIVE concepts document this file? (Superseded docs are history.)
const matches = [];
for (const { rel, fm } of await collectConcepts(okfDir)) {
  const resource = typeof fm.resource === "string" ? fm.resource : "";
  if (!resource || resource.split(path.sep).join("/") !== editedRel) continue;
  if (String(fm.status ?? "").toLowerCase() === "superseded") continue;
  matches.push({ rel, fm });
}
if (matches.length === 0) process.exit(0);

// Already consulted the catalog this session? Then the steering worked — pass.
const scan = data.transcript_path
  ? await scanTranscript(data.transcript_path)
  : null;
if (!scan || scan.readCatalog) process.exit(0);

// Deny at most once per session (marker file), so this can never hard-block.
const marker = path.join(
  os.tmpdir(),
  `okf-readgate-${data.session_id || "nosession"}.flag`,
);
try {
  await fs.access(marker);
  process.exit(0); // already gated once this session
} catch {
  // not gated yet
}
try {
  await fs.writeFile(marker, new Date().toISOString());
} catch {
  // best effort
}

const list = matches
  .map(({ rel, fm }) => `- ${rel} ("${fm.title || rel}")`)
  .join("\n");
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `\`${editedRel}\` is documented in the okf-lore catalog, which you have not consulted this session:\n${list}\n` +
        `Read it first (okf_get_concept) so the edit respects the documented contract, then re-apply the edit. This gate fires at most once per session.`,
    },
  }),
);
