import { promises as fs } from "node:fs";
import path from "node:path";
import { parseDoc } from "../parser/frontmatter.js";
import { basename, type Bundle } from "../bundle/loader.js";
import type { ValidationIssue } from "../types.js";

const RESERVED = new Set(["index.md", "log.md"]);

/** OKF v0.1 §9 conformance over a loaded bundle, plus broken-link warnings. */
export async function validateBundle(
  bundle: Bundle,
): Promise<ValidationIssue[]> {
  const issues: ValidationIssue[] = [];
  for (const c of bundle.concepts.values()) {
    const raw = await fs.readFile(path.join(bundle.root, c.path), "utf8");
    const { hasFrontmatter } = parseDoc(raw);
    if (!hasFrontmatter) {
      issues.push({
        path: c.path,
        severity: "error",
        message: "Missing YAML frontmatter block.",
      });
      continue;
    }
    const type = c.frontmatter.type;
    if (typeof type !== "string" || type.trim() === "") {
      issues.push({
        path: c.path,
        severity: "error",
        message: "Frontmatter `type` is missing or empty.",
      });
    }
    for (const l of c.links) {
      if (
        l.kind === "internal" &&
        l.resolved &&
        !bundle.concepts.has(l.resolved) &&
        !RESERVED.has(basename(l.resolved))
      ) {
        issues.push({
          path: c.path,
          severity: "warning",
          message: `Broken internal link → ${l.target}`,
        });
      }
    }
  }
  return issues;
}

/** Write-time guard: validate a concept BEFORE persisting it. */
export function validateForWrite(
  frontmatter: Record<string, unknown>,
  body: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const type = frontmatter.type;
  if (typeof type !== "string" || type.trim() === "") {
    issues.push({
      path: "<new>",
      severity: "error",
      message: "`type` is required and must be non-empty.",
    });
  }
  const prov = frontmatter.provenance;
  const hasProv =
    (typeof prov === "string" && prov.trim() !== "") ||
    (Array.isArray(prov) && prov.length > 0);
  if (!hasProv) {
    issues.push({
      path: "<new>",
      severity: "error",
      message:
        "`provenance` is required: cite a source (file:line, PR, URL, or decision).",
    });
  }
  if (!frontmatter.title)
    issues.push({
      path: "<new>",
      severity: "warning",
      message: "`title` recommended.",
    });
  if (!frontmatter.description) {
    issues.push({
      path: "<new>",
      severity: "warning",
      message: "`description` recommended.",
    });
  }
  if (!body || body.trim() === "") {
    issues.push({
      path: "<new>",
      severity: "warning",
      message: "Body is empty.",
    });
  }
  return issues;
}
