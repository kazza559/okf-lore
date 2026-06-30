---
type: Architecture Decision
title: Use okf-lore for project knowledge
description: A native MCP serving layer over OKF instead of slash commands or a bloated CLAUDE.md.
tags: [knowledge, architecture, mcp]
provenance: README.md
timestamp: 2026-06-20T00:00:00Z
status: active
---

# Context

Claude Code loses knowledge per context window. CLAUDE.md is loaded in full (context bloat + reduced
adherence); auto memory is per-repo, with no global tier and no search. The serving is implemented by
[the okf-lore MCP server](/services/mcp-server.md).

# Decision

Store project knowledge as an OKF bundle and serve it via a local MCP server (`okf-lore`) that the
agent calls natively (search / read / write), with write-time validation and required provenance.

# Consequences

- Retrieval is just-in-time: only a small router is injected at session start; bodies load on demand.
- Knowledge stays portable (plain OKF markdown) and auditable (log.md, supersede-not-delete).

# Citations

[1] See README.md for the design overview; the serving layer lives in src/server.ts.
