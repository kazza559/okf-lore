import { promises as fs } from "node:fs";
import path from "node:path";
import { stringifyDoc } from "../parser/frontmatter.js";
import { validateForWrite } from "../validate/validator.js";
import { parseGlobalUri } from "../bundle/mesh.js";
import type { ValidationIssue } from "../types.js";

export interface WriteArgs {
  path: string;
  type: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string[];
  provenance: string | string[];
  body: string;
  supersedes?: string;
}

export interface WriteResult {
  ok: boolean;
  path?: string;
  action?: string;
  issues?: ValidationIssue[];
}

export function safeJoin(root: string, rel: string): string {
  const clean = rel.replace(/^\//, "");
  const target = path.resolve(root, clean);
  const normalizedRoot = path.resolve(root);
  if (
    target !== normalizedRoot &&
    !target.startsWith(normalizedRoot + path.sep)
  ) {
    throw new Error(`Path escapes bundle root: ${rel}`);
  }
  return target;
}

export async function writeConcept(
  root: string,
  args: WriteArgs,
): Promise<WriteResult> {
  if (parseGlobalUri(args.path) !== null) {
    return {
      ok: false,
      issues: [
        {
          path: args.path,
          severity: "error",
          message:
            "The global store is read-only from a project. Use okf_propose_global to suggest a change for a human to merge.",
        },
      ],
    };
  }

  const rel = args.path.replace(/^\//, "");
  if (!rel.endsWith(".md")) {
    return {
      ok: false,
      issues: [
        { path: rel, severity: "error", message: "Path must end with .md" },
      ],
    };
  }

  const frontmatter: Record<string, unknown> = {
    type: args.type,
    title: args.title,
    description: args.description,
    resource: args.resource,
    tags: args.tags,
    provenance: args.provenance,
    status: "active",
    timestamp: new Date().toISOString(),
  };
  if (args.supersedes) frontmatter.supersedes = args.supersedes;
  for (const k of Object.keys(frontmatter))
    if (frontmatter[k] === undefined) delete frontmatter[k];

  const issues = validateForWrite(frontmatter, args.body);
  if (issues.some((i) => i.severity === "error")) {
    return { ok: false, issues };
  }

  const abs = safeJoin(root, rel);
  let action = "Create";
  try {
    await fs.access(abs);
    action = "Update";
  } catch {
    // new file
  }

  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(
    abs,
    stringifyDoc(frontmatter, "\n" + args.body.trim() + "\n"),
    "utf8",
  );
  await logChange(root, action, `${args.title ?? rel} (${rel})`);

  return {
    ok: true,
    path: rel,
    action,
    issues: issues.filter((i) => i.severity === "warning"),
  };
}

export async function logChange(
  root: string,
  action: string,
  desc: string,
): Promise<void> {
  const logPath = path.join(root, "log.md");
  const date = new Date().toISOString().slice(0, 10);
  const header = `## ${date}`;
  const entry = `* **${action}**: ${desc}`;

  let existing = "";
  try {
    existing = await fs.readFile(logPath, "utf8");
  } catch {
    // no log yet
  }
  if (!existing.trim()) existing = "# Log\n";

  let updated: string;
  if (existing.includes(header)) {
    updated = existing.replace(header, `${header}\n${entry}`);
  } else {
    const withoutTitle = existing.replace(/^#\s*Log\s*\r?\n?/, "").trimStart();
    updated = `# Log\n\n${header}\n${entry}\n${withoutTitle ? "\n" + withoutTitle : ""}`;
  }
  await fs.writeFile(
    logPath,
    updated.replace(/\n{3,}/g, "\n\n").trimEnd() + "\n",
    "utf8",
  );
}
