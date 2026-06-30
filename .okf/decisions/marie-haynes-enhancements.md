---
type: Architecture Decision
title: 'Playbooks, external freshness, and write-time link hints'
description: >-
  Three enhancements adapted from the Marie Haynes "OKF brain" article, mapped
  onto okf-lore's enforce-detectable philosophy.
tags:
  - architecture
  - playbook
  - freshness
  - graph
provenance:
  - 'https://www.mariehaynes.com/build-an-okf-brain-like-mine/'
  - src/server.ts (tool descriptions)
  - src/lint/lint.ts (stale-external)
  - src/tools/write.ts (related)
status: active
timestamp: '2026-06-30T11:15:48.224Z'
---

# Context

The Marie Haynes "OKF brain" article surfaces three ideas okf-lore under-served. We adapted each to
our principle: *machine-detectable → enforce; not detectable → steer + nudge*, reusing existing code.

# Decision

1. **Playbooks first-class.** `type: Playbook` records a repeatable, agent-executable procedure
   ("how we do X"). Kept `type` free-form (no schema change); made it operational by steering
   `okf_search_concepts` to look for a matching Playbook *before* starting a multi-step task, plus
   `CLAUDE.md`/README guidance. Example: [Verify an okf-lore change](/playbooks/verify-changes.md).
2. **External freshness (`stale-external`).** `okf_lint` previously skipped URL `resource`s. It now
   flags a URL resource not re-verified within a window (`last_verified` ?? `timestamp` vs
   `freshness_days`, default 90d). Deterministic + offline by design — it does NOT fetch the URL
   (that would make lint flaky/networked); a fetching checker, if ever wanted, belongs in a separate
   opt-in tool.
3. **Write-time link hints.** `okf_write` now returns `related`: lexically-similar concepts the new
   one does not yet link to (Karpathy "LLM wiki" connection-making). Non-blocking suggestion — the
   agent decides whether to wire them — turning orphan-avoidance from reactive (lint) to proactive.

# Consequences

- okf-lore stays ahead of the article's infra (MCP-native, provenance, supersede, mesh) while gaining
  its best ideas. Implements part of [Use okf-lore for project knowledge](/decisions/use-okf-lore.md);
  served by the [okf-lore MCP server](/services/mcp-server.md).
- Regression: `npm run test:mesh` now 30 checks (was 25).
