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
    | "stale-external"
    | "broken-global"
    | "stale-global"
    | "global-unresolved";
}

const DAY_MS = 86_400_000;
const DEFAULT_FRESHNESS_DAYS = 90;

function toMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "string") return Date.parse(v);
  return NaN;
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

  // 4. Staleness.
  //    - Local file `resource`: flag if the file changed in git AFTER the concept `timestamp`.
  //    - URL `resource`: no git history to diff against, so use a time-based freshness window
  //      (`last_verified` ?? `timestamp` vs `freshness_days`, default 90d). Deterministic and
  //      offline by design — we do NOT fetch the URL (that would make lint flaky/networked).
  const repoRoot = path.resolve(bundle.root, "..");
  for (const c of bundle.concepts.values()) {
    const resource =
      typeof c.frontmatter.resource === "string" ? c.frontmatter.resource : "";
    if (!resource) continue;
    const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(resource);

    const verifiedRaw: unknown = isUrl
      ? (c.frontmatter.last_verified ?? c.frontmatter.timestamp)
      : c.frontmatter.timestamp;
    const ts = toMs(verifiedRaw);
    if (Number.isNaN(ts)) {
      issues.push({
        path: c.path,
        severity: "warning",
        kind: "no-timestamp",
        message: isUrl
          ? "Has a URL `resource` but no/invalid `last_verified`/`timestamp`; cannot assess freshness."
          : "Has `resource` but no/invalid `timestamp`; cannot assess staleness.",
      });
      continue;
    }

    if (isUrl) {
      const fd = c.frontmatter.freshness_days;
      const days =
        typeof fd === "number" && fd > 0 ? fd : DEFAULT_FRESHNESS_DAYS;
      const ageDays = Math.floor((Date.now() - ts) / DAY_MS);
      if (ageDays > days) {
        issues.push({
          path: c.path,
          severity: "warning",
          kind: "stale-external",
          message: `Possibly stale: external \`${resource}\` not verified in ${ageDays} days (window ${days}d). Re-check it and bump \`last_verified\`.`,
        });
      }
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
