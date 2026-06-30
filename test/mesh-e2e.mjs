// End-to-end check for the Phase 3 global tier (Knowledge Mesh).
// Creates temp project + global bundles, drives the real MCP server over
// stdio, and asserts scope/extends/write-gate/cross-store behavior.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = mkdtempSync(join(tmpdir(), "okf-mesh-"));
const proj = join(root, "proj");
const glob = join(root, "global");

function w(dir, rel, body) {
  const p = join(dir, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
}

// --- global bundle (read-only store) ---
w(
  glob,
  "security/oauth2.md",
  `---
type: Convention
title: OAuth2 token policy
description: Org-wide OAuth2 standard.
status: active
provenance: "RFC-007"
timestamp: "2026-01-01T00:00:00Z"
---

Access tokens expire after 1 hour by default.
`,
);
w(
  glob,
  "security/legacy.md",
  `---
type: Convention
title: Legacy auth
description: Old approach.
status: superseded
superseded_by: security/oauth2.md
provenance: "RFC-001"
timestamp: "2025-01-01T00:00:00Z"
---

Deprecated.
`,
);

// --- project bundle ---
w(
  proj,
  "services/auth.md",
  `---
type: Service
title: Authentication Service
description: Project auth service.
extends: "global://security/oauth2.md"
status: active
provenance: "src/auth.ts:1"
timestamp: "2026-06-20T00:00:00Z"
---

Project specializes the global standard: tokens expire in 15 minutes.
`,
);
w(
  proj,
  "decisions/legacy-ref.md",
  `---
type: Architecture Decision
title: Uses legacy auth
description: References a superseded + a missing global concept.
status: active
provenance: "PR-42"
timestamp: "2026-06-20T00:00:00Z"
---

See [legacy](global://security/legacy.md) and [missing](global://security/missing.md).
`,
);
w(
  proj,
  "decisions/project-extends.md",
  `---
type: Architecture Decision
title: Extends a project concept
description: extends a plain project path, not a global URI.
extends: "decisions/legacy-ref.md"
status: active
provenance: "PR-7"
timestamp: "2026-06-20T00:00:00Z"
---

A non-global extends should not get a global pointer.
`,
);

// external-resource freshness (stale-external): an old URL resource vs a fresh one.
const nowISO = new Date().toISOString();
w(
  proj,
  "references/external-doc.md",
  `---
type: Reference
title: External API doc
description: Mirrors an external URL not re-verified in years.
resource: "https://example.com/api"
last_verified: "2020-01-01T00:00:00Z"
status: active
provenance: "https://example.com/api"
timestamp: "2020-01-01T00:00:00Z"
---

Should be flagged stale-external (window default 90d).
`,
);
w(
  proj,
  "references/fresh-doc.md",
  `---
type: Reference
title: Fresh external doc
description: Recently verified external doc.
resource: "https://example.com/fresh"
last_verified: "${nowISO}"
status: active
provenance: "https://example.com/fresh"
timestamp: "${nowISO}"
---

Recently verified; should NOT be flagged stale-external.
`,
);

const client = new Client({ name: "test", version: "0" });
const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
  env: { ...process.env, OKF_BUNDLE_DIR: proj, OKF_GLOBAL_DIR: glob },
});
await client.connect(transport);

const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
}
async function call(tool, args = {}) {
  const r = await client.callTool({ name: tool, arguments: args });
  const txt = r.content.map((c) => c.text).join("\n");
  try {
    return JSON.parse(txt);
  } catch {
    return txt;
  }
}

// 1. tool surface includes the new propose tool
const tools = (await client.listTools()).tools.map((t) => t.name);
check("okf_propose_global registered", tools.includes("okf_propose_global"));
check(
  "11 tools",
  tools.length === 11,
  `got ${tools.length}: ${tools.join(",")}`,
);

// 2. index scope=all shows both catalogs
const idx = await call("okf_get_index", { scope: "all" });
check("index has Project catalog", String(idx).includes("Project catalog"));
check("index has Global catalog", String(idx).includes("Global catalog"));
check(
  "index shows global:// path",
  String(idx).includes("global://security/oauth2.md"),
);

// 3. search scope=all surfaces global hits tagged + prefixed
const hits = await call("okf_search_concepts", {
  query: "token expire",
  scope: "all",
});
const globalHit = Array.isArray(hits) && hits.find((h) => h.scope === "global");
check("search returns a global hit", !!globalHit);
check(
  "global hit path is global://",
  globalHit && globalHit.path.startsWith("global://"),
);
const projHit = Array.isArray(hits) && hits.find((h) => h.scope === "project");
check("search returns a project hit", !!projHit);

// 4. get a global concept by URI returns its body
const gc = await call("okf_get_concept", {
  path: "global://security/oauth2.md",
});
check("global get scope=global", gc.scope === "global");
check("global get returns body", String(gc.body).includes("1 hour"));

// 5. extends is resolved lazily: pointer + status, NOT the global body inline
const pc = await call("okf_get_concept", { path: "services/auth.md" });
check("project concept scope=project", pc.scope === "project");
check("extends pointer present", pc.extends && pc.extends.resolved === true);
check("extends status active", pc.extends && pc.extends.status === "active");
check(
  "extends has hint, not full body",
  pc.extends && !!pc.extends.hint && pc.extends.body === undefined,
);
check(
  "project body not polluted with global text",
  !String(pc.body).includes("1 hour"),
);

// 5b. a non-global `extends` gets no global pointer (not surfaced as unresolved)
const pe = await call("okf_get_concept", {
  path: "decisions/project-extends.md",
});
check("non-global extends omits pointer", pe.extends === undefined);

// 5c. scope=project search excludes the global store entirely
const projOnly = await call("okf_search_concepts", {
  query: "token expire",
  scope: "project",
});
check(
  "scope=project search has no global hits",
  Array.isArray(projOnly) && projOnly.every((h) => h.scope === "project"),
);

// 6. write gate: global is read-only
const wg = await call("okf_write", {
  path: "global://security/x.md",
  type: "Convention",
  provenance: "test",
  body: "nope",
});
check(
  "okf_write rejects global path",
  wg.ok === false && JSON.stringify(wg.issues).includes("read-only"),
);
const dg = await call("okf_deprecate", { path: "global://security/oauth2.md" });
check(
  "okf_deprecate rejects global path",
  dg.ok === false && String(dg.error).includes("read-only"),
);

// 7. propose flow writes a proposal artifact into the PROJECT bundle
const pr = await call("okf_propose_global", {
  target: "global://security/oauth2.md",
  rationale: "We need 15-minute tokens for this project.",
  provenance: "PR-99",
});
check("propose ok", pr.ok === true);
check(
  "propose path mirrors target structure",
  pr.path === "proposals/security/oauth2.md",
);
// distinct targets must not collide onto the same proposal file
const pr2 = await call("okf_propose_global", {
  target: "global://security/legacy.md",
  rationale: "Legacy needs a note.",
  provenance: "PR-100",
});
check(
  "distinct targets get distinct proposal paths",
  pr2.ok === true && pr2.path === "proposals/security/legacy.md",
);
const badPropose = await call("okf_propose_global", {
  target: "not-a-global-uri",
  rationale: "x",
  provenance: "y",
});
check("propose rejects non-global target", badPropose.ok === false);

// 7b. write returns proactive link suggestions (Karpathy connection-making)
const wr = await call("okf_write", {
  path: "decisions/token-policy.md",
  type: "Architecture Decision",
  title: "Token expiry policy",
  description: "How long auth tokens live.",
  provenance: "PR-123",
  body: "Authentication tokens expire after 15 minutes; relates to the auth service and oauth standard.",
});
check("write ok", wr.ok === true);
check(
  "write returns related suggestions",
  Array.isArray(wr.related) && wr.related.length > 0,
);
check(
  "related excludes the concept itself",
  Array.isArray(wr.related) &&
    wr.related.every((r) => r.path !== "decisions/token-policy.md"),
);

// 8. cross-store lint: superseded ref -> stale-global, missing ref -> broken-global
const lint = await call("okf_lint");
const kinds = Array.isArray(lint) ? lint.map((i) => i.kind) : [];
check("lint flags stale-global", kinds.includes("stale-global"));
check("lint flags broken-global", kinds.includes("broken-global"));

// 8b. external-resource freshness: old URL flagged, fresh URL skipped
const staleExt = Array.isArray(lint)
  ? lint.filter((i) => i.kind === "stale-external")
  : [];
check(
  "stale-external flags the old external doc",
  staleExt.some((i) => i.path === "references/external-doc.md"),
);
check(
  "stale-external skips the freshly verified doc",
  staleExt.every((i) => i.path !== "references/fresh-doc.md"),
);

await client.close();
rmSync(root, { recursive: true, force: true });

let failed = 0;
for (const r of results) {
  const tag = r.ok ? "PASS" : "FAIL";
  if (!r.ok) failed++;
  console.log(`[${tag}] ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed === 0 ? 0 : 1);
