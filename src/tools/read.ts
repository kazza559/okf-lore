import type { Bundle } from "../bundle/loader.js";
import {
  bundlesForScope,
  displayPath,
  parseGlobalUri,
  resolveScopedPath,
  type Mesh,
  type Scope,
} from "../bundle/mesh.js";
import { search } from "../search/lexical.js";
import { getBacklinks, getNeighbors } from "../graph/graph.js";

export function normalizePath(p: string): string {
  return p.replace(/^\//, "");
}

/** Build a router/index for a single bundle. Project keeps its hand-written
 *  index.md verbatim; global paths are emitted as `global://…`. */
function oneBundleIndex(bundle: Bundle, scope: "project" | "global"): string {
  if (scope === "project" && bundle.rootIndex) return bundle.rootIndex;
  if (bundle.concepts.size === 0)
    return scope === "project"
      ? "(No concepts yet. Create some with okf_write.)\n"
      : "(No concepts.)\n";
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
    const link = displayPath(scope, c.path);
    const line = `* [${title}](${scope === "global" ? link : "/" + c.path})${
      desc ? " - " + desc : ""
    }`;
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top)!.push(line);
  }
  let out = "";
  for (const [g, lines] of [...groups].sort()) {
    out += `\n## ${g}\n${lines.sort().join("\n")}\n`;
  }
  return out;
}

export function buildIndex(mesh: Mesh, scope: Scope = "all"): string {
  const sections = bundlesForScope(mesh, scope).map(
    ({ scope: s, bundle }) =>
      `# ${s === "global" ? "Global" : "Project"} catalog\n${oneBundleIndex(
        bundle,
        s,
      )}`,
  );
  if (sections.length === 0)
    return "# Index\n\n(No concepts yet. Create some with okf_write.)\n";
  return sections.join("\n\n---\n\n");
}

export function listConcepts(
  mesh: Mesh,
  opts: {
    type?: string;
    tag?: string;
    limit?: number;
    offset?: number;
    scope?: Scope;
  },
) {
  const rows: {
    path: string;
    scope: "project" | "global";
    type: unknown;
    title: unknown;
    description: unknown;
    tags: unknown;
  }[] = [];
  for (const { scope: s, bundle } of bundlesForScope(
    mesh,
    opts.scope ?? "project",
  )) {
    for (const c of bundle.concepts.values()) {
      if (
        opts.type &&
        String(c.frontmatter.type ?? "").toLowerCase() !==
          opts.type.toLowerCase()
      )
        continue;
      if (opts.tag) {
        const tag = opts.tag.toLowerCase();
        const ok =
          Array.isArray(c.frontmatter.tags) &&
          c.frontmatter.tags.map((x) => String(x).toLowerCase()).includes(tag);
        if (!ok) continue;
      }
      rows.push({
        path: displayPath(s, c.path),
        scope: s,
        type: c.frontmatter.type,
        title: c.frontmatter.title ?? c.path,
        description: c.frontmatter.description ?? "",
        tags: c.frontmatter.tags ?? [],
      });
    }
  }
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 50;
  return rows
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(offset, offset + limit);
}

export function searchConcepts(
  mesh: Mesh,
  opts: { query: string; limit?: number; scope?: Scope },
) {
  const limit = opts.limit ?? 8;
  const hits: (ReturnType<typeof search>[number] & {
    scope: "project" | "global";
  })[] = [];
  for (const { scope: s, bundle } of bundlesForScope(
    mesh,
    opts.scope ?? "all",
  )) {
    for (const hit of search(bundle, opts.query, limit)) {
      hits.push({ ...hit, scope: s, path: displayPath(s, hit.path) });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Lazily describe a `global://…` extends target: pointer + status + summary,
 *  NOT the full body (the agent fetches that on demand). */
function resolveExtends(mesh: Mesh, uri: string) {
  const gp = parseGlobalUri(uri);
  if (gp === null)
    return { uri, resolved: false, note: "Not a global:// URI." };
  if (!mesh.global)
    return { uri, resolved: false, note: "No global bundle loaded." };
  const c = mesh.global.concepts.get(gp);
  if (!c)
    return {
      uri,
      resolved: false,
      note: "Global target not found in the global bundle.",
    };
  return {
    uri,
    resolved: true,
    scope: "global" as const,
    title: c.frontmatter.title ?? gp,
    description: c.frontmatter.description ?? "",
    status: c.frontmatter.status ?? "active",
    hint: `Read the full global body with okf_get_concept path="${uri}".`,
  };
}

export function getConcept(
  mesh: Mesh,
  opts: {
    path: string;
    includeBody?: boolean;
    includeLinks?: boolean;
    includeBacklinks?: boolean;
  },
) {
  const t = resolveScopedPath(mesh, opts.path);
  if ("error" in t) return { error: t.error };
  const c = t.bundle.concepts.get(t.path);
  if (!c) return { error: `Concept not found: ${opts.path}` };
  const result: Record<string, unknown> = {
    path: displayPath(t.scope, c.path),
    scope: t.scope,
    frontmatter: c.frontmatter,
  };
  if (opts.includeBody !== false) result.body = c.body;
  if (opts.includeLinks !== false) result.links = c.links;
  if (opts.includeBacklinks !== false)
    result.backlinks = getBacklinks(t.bundle, c.path).map((p) =>
      displayPath(t.scope, p),
    );
  // `extends` is for GLOBAL inheritance only: a non-global:// value (e.g. a
  // project path) is intentionally ignored here — express project→project
  // relationships with plain markdown links instead.
  if (
    typeof c.frontmatter.extends === "string" &&
    parseGlobalUri(c.frontmatter.extends) !== null
  )
    result.extends = resolveExtends(mesh, c.frontmatter.extends);
  return result;
}

export function neighbors(mesh: Mesh, opts: { path: string; depth?: number }) {
  const t = resolveScopedPath(mesh, opts.path);
  if ("error" in t) return { error: t.error };
  if (!t.bundle.concepts.has(t.path))
    return { error: `Concept not found: ${opts.path}` };
  return getNeighbors(t.bundle, t.path, Math.min(opts.depth ?? 1, 3)).map(
    (n) => ({ ...n, path: displayPath(t.scope, n.path) }),
  );
}

export function backlinks(mesh: Mesh, opts: { path: string }) {
  const t = resolveScopedPath(mesh, opts.path);
  if ("error" in t) return { error: t.error };
  if (!t.bundle.concepts.has(t.path))
    return { error: `Concept not found: ${opts.path}` };
  return getBacklinks(t.bundle, t.path).map((p) => displayPath(t.scope, p));
}
