import type { Bundle } from "../bundle/loader.js";
import { search } from "../search/lexical.js";
import { getBacklinks, getNeighbors } from "../graph/graph.js";

export function normalizePath(p: string): string {
  return p.replace(/^\//, "");
}

export function buildIndex(bundle: Bundle): string {
  if (bundle.rootIndex) return bundle.rootIndex;
  if (bundle.concepts.size === 0)
    return "# Index\n\n(No concepts yet. Create some with okf_write.)\n";
  const groups = new Map<string, string[]>();
  for (const c of bundle.concepts.values()) {
    const top = c.path.includes("/")
      ? c.path.slice(0, c.path.indexOf("/"))
      : ".";
    const title =
      typeof c.frontmatter.title === "string" ? c.frontmatter.title : c.path;
    const desc =
      typeof c.frontmatter.description === "string"
        ? c.frontmatter.description
        : "";
    const line = `* [${title}](/${c.path})${desc ? " - " + desc : ""}`;
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top)!.push(line);
  }
  let out = "# Index (generated)\n";
  for (const [g, lines] of [...groups].sort()) {
    out += `\n## ${g}\n${lines.sort().join("\n")}\n`;
  }
  return out;
}

export function listConcepts(
  bundle: Bundle,
  opts: { type?: string; tag?: string; limit?: number; offset?: number },
) {
  let items = [...bundle.concepts.values()];
  if (opts.type) {
    const t = opts.type.toLowerCase();
    items = items.filter(
      (c) => String(c.frontmatter.type ?? "").toLowerCase() === t,
    );
  }
  if (opts.tag) {
    const tag = opts.tag.toLowerCase();
    items = items.filter(
      (c) =>
        Array.isArray(c.frontmatter.tags) &&
        c.frontmatter.tags.map((x) => String(x).toLowerCase()).includes(tag),
    );
  }
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 50;
  return items
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(offset, offset + limit)
    .map((c) => ({
      path: c.path,
      type: c.frontmatter.type,
      title: c.frontmatter.title ?? c.path,
      description: c.frontmatter.description ?? "",
      tags: c.frontmatter.tags ?? [],
    }));
}

export function getConcept(
  bundle: Bundle,
  opts: {
    path: string;
    includeBody?: boolean;
    includeLinks?: boolean;
    includeBacklinks?: boolean;
  },
) {
  const p = normalizePath(opts.path);
  const c = bundle.concepts.get(p);
  if (!c) return { error: `Concept not found: ${opts.path}` };
  const result: Record<string, unknown> = {
    path: c.path,
    frontmatter: c.frontmatter,
  };
  if (opts.includeBody !== false) result.body = c.body;
  if (opts.includeLinks !== false) result.links = c.links;
  if (opts.includeBacklinks !== false)
    result.backlinks = getBacklinks(bundle, c.path);
  return result;
}

export function searchConcepts(
  bundle: Bundle,
  opts: { query: string; limit?: number },
) {
  return search(bundle, opts.query, opts.limit ?? 8);
}

export function neighbors(
  bundle: Bundle,
  opts: { path: string; depth?: number },
) {
  const p = normalizePath(opts.path);
  if (!bundle.concepts.has(p))
    return { error: `Concept not found: ${opts.path}` };
  return getNeighbors(bundle, p, Math.min(opts.depth ?? 1, 3));
}

export function backlinks(bundle: Bundle, opts: { path: string }) {
  const p = normalizePath(opts.path);
  if (!bundle.concepts.has(p))
    return { error: `Concept not found: ${opts.path}` };
  return getBacklinks(bundle, p);
}
