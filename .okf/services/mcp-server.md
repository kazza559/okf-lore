---
type: Service
title: okf-lore MCP server
description: TypeScript stdio MCP server exposing OKF read/write tools over the .okf bundle.
resource: src/index.ts
tags: [mcp, typescript, serving]
provenance: src/server.ts
timestamp: 2026-06-20T00:00:00Z
status: active
---

# Overview

A stdio MCP server (`src/index.ts` wires `src/server.ts`) that loads the local `.okf/` bundle and
exposes read tools (search, get, neighbors, backlinks, index) plus `okf_write` with validate-on-write.

# Tools

See the tool descriptions registered in `src/server.ts`. Writes require `provenance` and run
conformance checks before touching disk.

# Related

Implements the decision in [Use okf-lore for project knowledge](/decisions/use-okf-lore.md).
