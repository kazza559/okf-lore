#!/usr/bin/env node
// PostToolUse hook: when a file is edited, nudge to update any concept whose
// `resource` points at that file (deterministic staleness signal, not auto-write).
import path from "node:path";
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

const tool = data.tool_name || "";
if (!/^(Edit|Write|MultiEdit)$/.test(tool)) process.exit(0);
const filePath =
  data.tool_input && (data.tool_input.file_path || data.tool_input.path);
if (!filePath) process.exit(0);

const editedRel = path
  .relative(projectDir, path.resolve(filePath))
  .split(path.sep)
  .join("/");
if (editedRel.startsWith("..")) process.exit(0); // outside the project

const matches = [];
for (const { rel, fm } of await collectConcepts(okfDir)) {
  const resource = typeof fm.resource === "string" ? fm.resource : "";
  if (resource && resource.split(path.sep).join("/") === editedRel) {
    const superseded =
      String(fm.status ?? "").toLowerCase() === "superseded"
        ? ", superseded"
        : "";
    matches.push(`- ${rel} ("${fm.title || rel}"${superseded})`);
  }
}
if (matches.length === 0) process.exit(0);

const ctx = [
  `You edited \`${editedRel}\`, documented by ${matches.length} okf-lore concept(s):`,
  ...matches,
  "If this change affects the documented contract/behavior, update the concept with okf_write (bump timestamp; provenance required). If the asset was removed, use okf_deprecate. Skip if the edit is cosmetic.",
].join("\n");

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: ctx,
    },
  }),
);
