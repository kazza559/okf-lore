// Shared helpers for the capture hooks (stop.mjs, precompact.mjs).
//
// Both hooks answer the same question from the session transcript: "did real
// work happen (code edits OR heavy research) without anything being recorded in
// okf-lore?" — and if so, nudge the model to capture it (DRAFT first, then the
// user reviews). Keeping the scan + guidance here avoids drift between hooks.
import { promises as fs } from "node:fs";

// A session with at least this many research reads (docs / other MCP servers)
// counts as "research-heavy" even if no code was edited — the case the old Stop
// hook missed entirely.
export const RESEARCH_THRESHOLD = 5;

/** A tool call that means "the agent was learning from an external source." */
function isResearch(name) {
  // okf-lore's own reads are catalog browsing, not new knowledge to capture.
  if (/okf_/.test(name) || /^mcp__okf-lore__/.test(name)) return false;
  // Any other MCP server = an internal/external knowledge source.
  if (/^mcp__/.test(name)) return true;
  return /^(Read|Grep|Glob|WebFetch|WebSearch)$/.test(name);
}

/**
 * Scan a Claude Code transcript (JSONL) for signals. Returns null if the
 * transcript can't be read.
 */
export async function scanTranscript(transcriptPath) {
  let raw;
  try {
    raw = await fs.readFile(transcriptPath, "utf8");
  } catch {
    return null;
  }
  let editedCode = false;
  let wroteKnowledge = false;
  let researchCount = 0;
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
      const n = item.name;
      if (/^(Edit|Write|MultiEdit)$/.test(n)) editedCode = true;
      if (/okf_write|okf_deprecate|okf_propose_global/.test(n))
        wroteKnowledge = true;
      if (isResearch(n)) researchCount++;
    }
  }
  return {
    editedCode,
    wroteKnowledge,
    researchCount,
    researchHeavy: researchCount >= RESEARCH_THRESHOLD,
  };
}

/** True when there is unrecorded work worth a capture nudge. */
export function shouldNudge(scan) {
  return (
    !!scan && !scan.wroteKnowledge && (scan.editedCode || scan.researchHeavy)
  );
}

/**
 * The capture instruction injected into the nudge. "Draft first, the user
 * reviews" — never write silently (protects catalog quality).
 */
export const CAPTURE_GUIDANCE = [
  "Capture the DURABLE, non-derivable knowledge into okf-lore — but DRAFT FIRST, then let the user review:",
  "1. Distill what was learned into a SHORT proposed list of concepts (bundle path, type, one-line summary each). For docs/specs prefer type 'Reference'; use 'Domain Concept' / 'Playbook' / 'Architecture Decision' as fits.",
  "2. okf_search_concepts each topic first to avoid duplicates — update or okf_deprecate/supersede instead of re-creating.",
  "3. SHOW the user the proposed list and wait for a quick go-ahead (they may trim it). Do NOT write silently.",
  "4. On confirmation, okf_write each: provenance is REQUIRED (cite the internal doc id / MCP tool / URL); if the source is a URL, also set resource + last_verified (today) + freshness_days. Link related concepts, then okf_lint.",
  "If nothing durable emerged (routine, ephemeral, or already obvious in the code), capture NOTHING — just continue.",
].join("\n");
