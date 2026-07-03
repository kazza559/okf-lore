---
type: Review Findings
title: 'Deep review 2026-07: known limitations & risks'
description: >-
  Six limitations found in the 2026-07 full-source review; findings 1–4 since
  fixed/mitigated (Unicode search, hook thresholds, bundle cache, PreToolUse
  read gate).
tags:
  - review
  - limitations
  - roadmap
provenance:
  - 'src/search/lexical.ts:4'
  - 'src/bundle/loader.ts:17-30'
  - 'hooks/lib.mjs:20-26'
  - hooks/pre-tool-use.mjs
  - >-
    session 2026-07-03: headless probes A/B/C with claude -p --model sonnet; npm
    test 31+22+30 all passed
status: active
timestamp: '2026-07-03T13:23:30.078Z'
---

Findings from a full read of the source on 2026-07-03. Status updated the same day after the
prioritized fixes landed (suite green: 31 unit + 22 hooks + 30 mesh e2e).

## Findings and status

1. **Search tokenizer dropped non-ASCII** — **FIXED**: `tokenize` now uses `/[\p{L}\p{N}]+/gu`
   with NFC normalization, so Vietnamese (diacritic-heavy) text is searchable; NFD queries match
   NFC bodies. Regression tests in test/unit.mjs.
2. **Full bundle reload on every tool call** — **FIXED**: `loadBundle` keeps an mtime+size cache
   keyed by resolved root; unchanged files reuse the parsed Concept object, deletions prune on
   rebuild. Remaining (accepted for now): O(n) backlink scans in graph traversal and one `git`
   process per `resource` concept in lint.
3. **Stop-hook nudge fatigue** — **FIXED**: signals are now DISTINCT sources, not raw call counts;
   external sources (WebFetch/WebSearch/other MCP) weigh 3, local reads 1, threshold 15; edits
   only count at ≥ 2 distinct files (hooks/lib.mjs).
4. **Read-side compliance unenforceable** — **CONFIRMED EMPIRICALLY, then MITIGATED**. Headless
   probes (claude -p, sonnet, production setup: router injected + CLAUDE.md steering + MCP on)
   edited `src/bundle/mesh.ts` — documented by [Global tier](/decisions/global-tier.md) — with
   ZERO catalog reads (0/2 probes complied). Mitigation: `hooks/pre-tool-use.mjs`, a PreToolUse
   **read gate** that denies ONCE per session when an Edit/Write targets a `resource`-documented
   file and the transcript shows no catalog read, naming the exact concept(s) to read. Probe C
   verified the loop end-to-end: Edit → deny → okf_get_concept(decisions/global-tier.md) → Edit
   passes. Marker file caps at one deny per session so it can never hard-block.
5. **Writes are not atomic** — OPEN: direct `fs.writeFile`, no temp+rename or locking; concurrent
   sessions can clobber `log.md`.
6. **Lint assumes repo root = `bundle.root/..`** — OPEN (`src/lint/lint.ts:87`): silently wrong
   when `OKF_BUNDLE_DIR` points outside the repo; undocumented assumption.

## Empirical note (probe method)

`claude -p "<small edit task in a documented file>" --output-format stream-json` and grep the
transcript for `mcp__okf-lore` tool_use entries. Cheap, repeatable compliance measurement — worth
re-running when models or steering text change.

Context: serving layer described in [the okf-lore MCP server](/services/mcp-server.md); founding
rationale in [Use okf-lore for project knowledge](/decisions/use-okf-lore.md).
