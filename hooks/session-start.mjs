#!/usr/bin/env node
// SessionStart hook: inject a small router (the .okf concept index) into context.
// Native retrieval entry point — the agent learns WHAT knowledge exists without loading bodies.
import { promises as fs } from "node:fs";
import path from "node:path";

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const okfDir = path.join(projectDir, ".okf");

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
if (files.length === 0) process.exit(0);

const lines = [];
for (const rel of files.sort()) {
  const raw = await fs.readFile(path.join(okfDir, rel), "utf8").catch(() => "");
  const fm = parseFrontmatter(raw);
  lines.push(
    `- ${rel} — ${fm.title || rel}${fm.description ? `: ${fm.description}` : ""}`,
  );
}

const ctx = [
  "okf-lore knowledge catalog is available via MCP (tools: okf_search_concepts, okf_get_concept, okf_get_neighbors, okf_get_index, okf_write).",
  "Consult it before touching documented areas; write durable knowledge back with okf_write (provenance required). Detailed when-to-use rules are in each tool's description.",
  "",
  "Project concepts (.okf/):",
  ...lines,
].join("\n");

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: ctx,
    },
  }),
);
