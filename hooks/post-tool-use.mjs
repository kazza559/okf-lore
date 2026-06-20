#!/usr/bin/env node
// PostToolUse hook: when a file is edited, nudge to update any concept whose
// `resource` points at that file (deterministic staleness signal, not auto-write).
import { promises as fs } from "node:fs";
import path from "node:path";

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

function parseFrontmatter(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  const fm = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const mm = /^([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
      if (mm) fm[mm[1]] = mm[2].replace(/^["']|["']$/g, "").trim();
    }
  }
  return fm;
}

async function walk(dir, base, out) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) await walk(path.join(dir, e.name), rel, out);
    else if (
      e.isFile() &&
      e.name.endsWith(".md") &&
      e.name !== "index.md" &&
      e.name !== "log.md"
    )
      out.push(rel);
  }
}

const files = [];
await walk(okfDir, "", files);

const matches = [];
for (const rel of files) {
  const raw = await fs.readFile(path.join(okfDir, rel), "utf8").catch(() => "");
  const fm = parseFrontmatter(raw);
  if (fm.resource && fm.resource.split(path.sep).join("/") === editedRel) {
    matches.push(
      `- ${rel} ("${fm.title || rel}"${fm.status === "superseded" ? ", superseded" : ""})`,
    );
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
