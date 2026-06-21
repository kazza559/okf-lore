#!/usr/bin/env node
// Stop hook: the deterministic backstop for the one write-trigger gap.
//
// PostToolUse catches staleness (an edited file whose `resource` is documented),
// but an insight that emerges mid-conversation — a decision + rationale, a new
// service/API shape, a domain rule, a gotcha — has no file path to detect. It
// relies on the model remembering to call okf_write, which is probabilistic.
//
// At session end, if code was edited but nothing was captured in okf-lore, nudge
// once: blocking the stop with a reason is the ONLY way a Stop hook can reach the
// model (it cannot inject additionalContext). Guarded so it fires at most once
// and never on routine/no-op sessions.
import { promises as fs } from "node:fs";

let input = "";
for await (const chunk of process.stdin) input += chunk;
let data = {};
try {
  data = JSON.parse(input || "{}");
} catch {
  process.exit(0);
}

// Avoid loops: if this stop is already the result of a prior Stop-hook block,
// let it stop.
if (data.stop_hook_active) process.exit(0);

const transcriptPath = data.transcript_path;
if (!transcriptPath) process.exit(0);

let raw = "";
try {
  raw = await fs.readFile(transcriptPath, "utf8");
} catch {
  process.exit(0);
}

let editedCode = false;
let wroteKnowledge = false;
for (const line of raw.split(/\r?\n/)) {
  if (!line.trim()) continue;
  let evt;
  try {
    evt = JSON.parse(line);
  } catch {
    continue;
  }
  const content = evt && evt.message && evt.message.content;
  if (!Array.isArray(content)) continue;
  for (const item of content) {
    if (!item || item.type !== "tool_use" || typeof item.name !== "string")
      continue;
    // Built-in edit tools are named exactly Edit/Write/MultiEdit.
    if (/^(Edit|Write|MultiEdit)$/.test(item.name)) editedCode = true;
    // okf-lore writes may be namespaced (mcp__okf-lore__okf_write).
    if (/okf_write|okf_deprecate|okf_propose_global/.test(item.name))
      wroteKnowledge = true;
  }
}

// Nudge only when real work happened AND nothing was captured yet.
if (!editedCode || wroteKnowledge) process.exit(0);

const reason = [
  "Before ending: you edited code this session but recorded nothing in the okf-lore catalog.",
  "If a DURABLE, non-derivable piece of knowledge emerged — an architecture decision (with rationale), a new service/API/DB shape, a domain rule, or a non-obvious gotcha — capture it now with okf_write (provenance required).",
  "If nothing durable emerged (routine edits, a refactor, or it is already obvious in the code), do NOT write anything — just stop.",
].join("\n");

process.stdout.write(JSON.stringify({ decision: "block", reason }));
