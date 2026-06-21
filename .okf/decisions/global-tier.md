---
type: Architecture Decision
title: 'Global tier (Knowledge Mesh): read-only, lazy, gated'
description: How okf-lore layers a shared global ~/.okf store under the project bundle.
resource: src/bundle/mesh.ts
tags:
  - mesh
  - global
  - phase-3
provenance:
  - PLAN.md §5
  - 'Phase 3 implementation: src/bundle/mesh.ts, src/tools/propose.ts'
status: active
timestamp: '2026-06-21T06:25:29.928Z'
---

okf-lore serves a **mesh** of two OKF bundles: the project `./.okf/` (read/write) and an
optional global `~/.okf/` (read-only, shared across repos). Override the global root with
`OKF_GLOBAL_DIR`; if absent, the mesh degrades to project-only.

**Decisions & rationale:**

- **Separate path spaces, no eager merge.** Global concepts are addressed with `global://<path>`
  URIs; project concepts use plain bundle-relative paths. Each bundle keeps its own
  links/graph intact. Scope (`project|global|all`) is resolved at the tool boundary.
- **Lazy `extends` resolution.** A project concept may declare `extends: global://…`. On read,
  `okf_get_concept` attaches a *pointer* (title, description, status, hint) — NOT the global
  body — so the agent inherits "the why" cheaply and fetches the full global doc only on demand.
  This avoids token burn and stops the agent from blindly concatenating two sources.
- **Write gate.** `okf_write`/`okf_deprecate` reject `global://` paths. Contribution-back goes
  through `okf_propose_global`, which writes a `proposals/…` artifact in the *project* bundle for
  a human to merge into the global store. A project-scope agent editing global would corrupt
  context for every other repo.
- **Cross-store lint.** `okf_lint` flags `global://` references that no longer resolve
  (`broken-global`) or whose target is `superseded`/`deprecated` (`stale-global`). This only
  works because the global store supersedes-not-deletes, so old references keep resolving.

See also the decision to use okf-lore at [use-okf-lore](/decisions/use-okf-lore.md).
