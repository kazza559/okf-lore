// Shared helpers for the capture hooks (stop.mjs, precompact.mjs).
//
// Both hooks answer the same question from the session transcript: "did real
// work happen (code edits OR heavy research) without anything being recorded in
// okf-lore?" — and if so, nudge the model to capture it (DRAFT first, then the
// user reviews). Keeping the scan + guidance here avoids drift between hooks.
//
// Noise control (2026-07 review, finding 3): raw tool-call counts made nearly
// every session "research-heavy", so the nudge fired constantly and pressured
// the model to over-capture. Signals are now:
//   - DISTINCT sources, not raw calls (re-reading one file is not more research);
//   - external sources (WebFetch/WebSearch/other MCP servers) weighted heavier
//     than local file reads (reading your own code is routine coding);
//   - code edits only count once they span EDIT_THRESHOLD distinct files
//     (a one-file touch-up rarely produces durable knowledge).
import { promises as fs } from "node:fs";

/** Research score at/above which a session counts as research-heavy.
 *  Score = 3 × distinct external sources + 1 × distinct local reads,
 *  so e.g. 5 external docs or 15 distinct local files qualify. */
export const RESEARCH_THRESHOLD = 15;
export const EXTERNAL_WEIGHT = 3;
/** Distinct files edited before an edit session warrants a capture nudge. */
export const EDIT_THRESHOLD = 2;

/** "external" = learning from outside the working tree; "local" = own files. */
function researchKind(name) {
  // okf-lore's own reads are catalog browsing, not new knowledge to capture.
  if (/okf_/.test(name) || /^mcp__okf-lore__/.test(name)) return null;
  // Any other MCP server = an internal/external knowledge source.
  if (/^mcp__/.test(name) || /^(WebFetch|WebSearch)$/.test(name))
    return "external";
  if (/^(Read|Grep|Glob)$/.test(name)) return "local";
  return null;
}

/** Stable identity for a tool call so repeats of the same source dedupe. */
function sourceKey(name, input) {
  const primary =
    input &&
    (input.file_path || input.url || input.path || input.pattern || input.query);
  return `${name}:${primary ?? JSON.stringify(input ?? {})}`;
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
  const editedFiles = new Set();
  const external = new Set();
  const local = new Set();
  let wroteKnowledge = false;
  let readCatalog = false;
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
      if (/^(Edit|Write|MultiEdit)$/.test(n)) {
        editedFiles.add(
          (item.input && (item.input.file_path || item.input.path)) ||
            sourceKey(n, item.input),
        );
      }
      if (/okf_write|okf_deprecate|okf_propose_global/.test(n))
        wroteKnowledge = true;
      if (/okf_(get|search|list)/.test(n)) readCatalog = true;
      const kind = researchKind(n);
      if (kind === "external") external.add(sourceKey(n, item.input));
      else if (kind === "local") local.add(sourceKey(n, item.input));
    }
  }
  const researchScore = EXTERNAL_WEIGHT * external.size + local.size;
  return {
    editedCode: editedFiles.size >= EDIT_THRESHOLD,
    editedFileCount: editedFiles.size,
    wroteKnowledge,
    readCatalog,
    researchScore,
    researchHeavy: researchScore >= RESEARCH_THRESHOLD,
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
