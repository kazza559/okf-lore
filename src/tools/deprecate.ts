import { promises as fs } from "node:fs";
import { parseDoc, stringifyDoc } from "../parser/frontmatter.js";
import { basename } from "../bundle/loader.js";
import { parseGlobalUri } from "../bundle/mesh.js";
import { logChange, safeJoin } from "./write.js";

export interface DeprecateArgs {
  path: string;
  supersededBy?: string;
  reason?: string;
}

export interface DeprecateResult {
  ok: boolean;
  path?: string;
  superseded_by?: string;
  linkedReplacement?: boolean;
  error?: string;
}

function rel(p: string): string {
  return p.replace(/^\//, "");
}

const RESERVED = new Set(["index.md", "log.md"]);

/** Resolve a bundle-relative concept path, rejecting reserved files and any path that escapes the bundle root. */
function resolveConcept(
  root: string,
  p: string,
): { abs: string } | { error: string } {
  if (parseGlobalUri(p) !== null)
    return {
      error: `The global store is read-only from a project: ${p}. Use okf_propose_global instead.`,
    };
  const r = rel(p);
  if (!r.endsWith(".md")) return { error: `Path must end with .md: ${p}` };
  if (RESERVED.has(basename(r)))
    return { error: `Reserved file is not a concept: ${p}` };
  try {
    return { abs: safeJoin(root, r) };
  } catch {
    return { error: `Path escapes bundle root: ${p}` };
  }
}

function stripBanner(body: string): string {
  return body.replace(/^\s*>\s*\*\*Deprecated\*\*[^\n]*\n+/, "");
}

/** Supersede a concept without deleting it: set status + superseded_by, keep history. */
export async function deprecateConcept(
  root: string,
  args: DeprecateArgs,
): Promise<DeprecateResult> {
  const t = resolveConcept(root, args.path);
  if ("error" in t) return { ok: false, error: t.error };
  const target = rel(args.path);
  const abs = t.abs;

  const by = args.supersededBy ? rel(args.supersededBy) : undefined;
  let byAbs: string | undefined;
  if (args.supersededBy) {
    const b = resolveConcept(root, args.supersededBy);
    if ("error" in b) return { ok: false, error: b.error };
    byAbs = b.abs;
  }

  let raw: string;
  try {
    raw = await fs.readFile(abs, "utf8");
  } catch {
    return { ok: false, error: `Concept not found: ${args.path}` };
  }

  const { data, body } = parseDoc(raw);
  data.status = "superseded";
  data.timestamp = new Date().toISOString();
  if (by) data.superseded_by = by;

  const date = new Date().toISOString().slice(0, 10);
  const banner =
    `> **Deprecated** (${date})${args.reason ? `: ${args.reason}` : ""}.` +
    (by ? ` Superseded by [${by}](/${by}).` : "");
  const finalBody = `\n${banner}\n\n${stripBanner(body).trim()}\n`;
  await fs.writeFile(abs, stringifyDoc(data, finalBody), "utf8");

  // Link the replacement back (supersedes), if it exists.
  let linkedReplacement = false;
  if (byAbs) {
    try {
      const parsed = parseDoc(await fs.readFile(byAbs, "utf8"));
      parsed.data.supersedes = target;
      await fs.writeFile(byAbs, stringifyDoc(parsed.data, parsed.body), "utf8");
      linkedReplacement = true;
    } catch {
      // replacement concept may not exist yet; that's fine
    }
  }

  await logChange(
    root,
    "Deprecate",
    `${target}${by ? ` -> superseded by ${by}` : ""}`,
  );
  return { ok: true, path: target, superseded_by: by, linkedReplacement };
}
