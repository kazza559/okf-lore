---
type: Playbook
title: Verify an okf-lore change
description: >-
  Repeatable definition-of-done before claiming an okf-lore change works or
  opening a PR.
tags:
  - playbook
  - verification
  - ci
provenance:
  - README.md Bước 1–4
  - test/mesh-e2e.mjs
status: active
timestamp: '2026-06-30T11:14:41.159Z'
---

# When to use

Run this before claiming an okf-lore change works, or before opening a PR. It is the repeatable
"definition of done" for this repo — follow the steps in order rather than improvising.

# Steps

1. **Build** — `npm run build` must exit 0 (compiles `src/` → `dist/index.js`, the MCP entry).
2. **Regression** — `npm test` runs build + unit + hooks + mesh suites; all must pass (the mesh suite
   prints `30/30`). It drives the REAL MCP server over stdio plus unit/hook tests, so it exercises tool
   wiring and the pure helpers, not just one layer.
3. **Lint the bundle** — call `okf_lint` and clear any new conformance / broken-link / orphan /
   `stale` / `stale-external` issues your change introduced.
4. **Reload for server/hook edits** — changes to `src/server.ts` (tool descriptions/schema) or
   `hooks/*.mjs` only take effect after `npm run build` AND reopening the Claude Code session. Confirm
   with `/mcp` → `okf-lore` listed with 11 tools.

# Notes

- Tool descriptions are the policy surface; keep "when to use" rules there, not in `CLAUDE.md`.
- The server being verified is the [okf-lore MCP server](/services/mcp-server.md).
