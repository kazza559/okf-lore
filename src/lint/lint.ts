import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { extractLinks } from "../parser/links.js";
import { getBacklinks } from "../graph/graph.js";
import { validateBundle } from "../validate/validator.js";
import { parseGlobalUri } from "../bundle/mesh.js";
import type { Bundle } from "../bundle/loader.js";
import type { ValidationIssue } from "../types.js";

const execFileP = promisify(execFile);

export interface LintIssue extends ValidationIssue {
  kind:
    | "conformance"
    | "broken-link"
    | "orphan"
    | "stale"
    | "no-timestamp"
    | "broken-global"
    | "stale-global"
    | "global-unresolved";
}

/** Health check producing a review queue (does not auto-fix).
 *  Pass the global bundle to also run cross-store checks (PLAN §5.5). */
export async function lintBundle(
  bundle: Bundle,
  global?: Bundle,
): Promise<LintIssue[]> {
  const issues: LintIssue[] = [];

  // 1. Conformance + broken links (reuse the §9 validator).
  for (const v of await validateBundle(bundle)) {
    issues.push({
      ...v,
      kind: v.message.startsWith("Broken internal link")
        ? "broken-link"
        : "conformance",
    });
  }

  // 2. Build the "referenced" set from concept links AND reserved index/log files.
  const referenced = new Set<string>();
  for (const c of bundle.concepts.values()) {
    for (const l of c.links)
      if (l.kind === "internal" && l.resolved) referenced.add(l.resolved);
  }
  for (const relFile of bundle.reserved) {
    try {
      const raw = await fs.readFile(path.join(bundle.root, relFile), "utf8");
      for (const l of extractLinks(raw, relFile))
        if (l.kind === "internal" && l.resolved) referenced.add(l.resolved);
    } catch {
      // ignore unreadable reserved file
    }
  }

  // 3. Orphans: not referenced by any concept or index.
  for (const c of bundle.concepts.values()) {
    if (!referenced.has(c.path) && getBacklinks(bundle, c.path).length === 0) {
      issues.push({
        path: c.path,
        severity: "warning",
        kind: "orphan",
        message: "Orphan: no concept or index links to this.",
      });
    }
  }

  // 4. Staleness: `resource` file changed in git after the concept `timestamp`.
  const repoRoot = path.resolve(bundle.root, "..");
  for (const c of bundle.concepts.values()) {
    const resource =
      typeof c.frontmatter.resource === "string" ? c.frontmatter.resource : "";
    if (!resource || /^[a-z][a-z0-9+.-]*:\/\//i.test(resource)) continue; // skip empty / URLs
    const tsRaw: unknown = c.frontmatter.timestamp;
    const ts =
      tsRaw instanceof Date
        ? tsRaw.getTime()
        : typeof tsRaw === "string"
          ? Date.parse(tsRaw)
          : NaN;
    if (Number.isNaN(ts)) {
      issues.push({
        path: c.path,
        severity: "warning",
        kind: "no-timestamp",
        message:
          "Has `resource` but no/invalid `timestamp`; cannot assess staleness.",
      });
      continue;
    }
    const commitISO = await lastCommitISO(repoRoot, resource);
    if (commitISO) {
      const commitMs = Date.parse(commitISO);
      if (!Number.isNaN(commitMs) && commitMs > ts) {
        issues.push({
          path: c.path,
          severity: "warning",
          kind: "stale",
          message: `Possibly stale: \`${resource}\` changed ${commitISO} after concept timestamp ${new Date(ts).toISOString()}.`,
        });
      }
    }
  }

  // 5. Cross-store: every `global://` reference (in `extends` or body links)
  //    must resolve in the global bundle; superseded/deprecated targets mean a
  //    newer version may exist. Only meaningful with supersede-not-delete.
  for (const c of bundle.concepts.values()) {
    const refs = new Set<string>();
    if (typeof c.frontmatter.extends === "string")
      refs.add(c.frontmatter.extends);
    for (const l of c.links) if (l.kind === "global") refs.add(l.target);

    for (const uri of refs) {
      const gp = parseGlobalUri(uri);
      if (gp === null) continue;
      if (!global) {
        issues.push({
          path: c.path,
          severity: "warning",
          kind: "global-unresolved",
          message: `References \`${uri}\` but no global bundle is loaded to resolve it.`,
        });
        continue;
      }
      const target = global.concepts.get(gp);
      if (!target) {
        issues.push({
          path: c.path,
          severity: "error",
          kind: "broken-global",
          message: `Global reference does not resolve: \`${uri}\`.`,
        });
        continue;
      }
      const status = String(
        target.frontmatter.status ?? "active",
      ).toLowerCase();
      if (status === "superseded" || status === "deprecated") {
        const by =
          typeof target.frontmatter.superseded_by === "string"
            ? ` (superseded_by ${target.frontmatter.superseded_by})`
            : "";
        issues.push({
          path: c.path,
          severity: "warning",
          kind: "stale-global",
          message: `Global reference \`${uri}\` is ${status}; a newer version may exist${by}.`,
        });
      }
    }
  }

  return issues;
}

async function lastCommitISO(
  repoRoot: string,
  file: string,
): Promise<string | null> {
  try {
    const { stdout } = await execFileP(
      "git",
      ["log", "-1", "--format=%cI", "--", file],
      { cwd: repoRoot },
    );
    return stdout.trim() || null;
  } catch {
    return null;
  }
}
