#!/usr/bin/env node
// SessionStart hook: inject a small router (the .okf concept index) into context.
// Native retrieval entry point — the agent learns WHAT knowledge exists without loading bodies.
import path from "node:path";
import { collectConcepts } from "./okf.mjs";

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const okfDir = path.join(projectDir, ".okf");

const concepts = await collectConcepts(okfDir);
if (concepts.length === 0) process.exit(0);

const lines = concepts.map(
  ({ rel, fm }) =>
    `- ${rel} — ${fm.title || rel}${fm.description ? `: ${fm.description}` : ""}`,
);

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
