import { promises as fs } from "node:fs";
import path from "node:path";
import { parseDoc } from "../parser/frontmatter.js";
import { extractLinks } from "../parser/links.js";
import type { Concept, Frontmatter } from "../types.js";

export interface Bundle {
  root: string;
  concepts: Map<string, Concept>;
  /** Raw content of the bundle-root index.md, if present. */
  rootIndex?: string;
  reserved: Set<string>;
}

const RESERVED = new Set(["index.md", "log.md"]);

// mtime+size cache: every MCP tool call re-loads the bundle, and the global
// store shared across repos can grow large — re-parsing unchanged files each
// call is the scalability ceiling flagged in the 2026-07 review. Keyed by
// resolved root; rebuilt (and thus pruned of deleted files) on every load.
interface CacheEntry {
  mtimeMs: number;
  size: number;
  /** Parsed concept for concept files; raw text for reserved files. */
  concept?: Concept;
  raw?: string;
}
const bundleCache = new Map<string, Map<string, CacheEntry>>();

/** Drop all cached parses (tests / long-lived callers). */
export function clearBundleCache(): void {
  bundleCache.clear();
}

async function walk(dir: string, base: string, out: string[]): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) {
      await walk(path.join(dir, e.name), rel, out);
    } else if (e.isFile() && e.name.endsWith(".md")) {
      out.push(rel);
    }
  }
}

export function basename(p: string): string {
  return p.includes("/") ? p.slice(p.lastIndexOf("/") + 1) : p;
}

export async function loadBundle(root: string): Promise<Bundle> {
  const cacheKey = path.resolve(root);
  const prev = bundleCache.get(cacheKey);
  const next = new Map<string, CacheEntry>();

  const bundle: Bundle = { root, concepts: new Map(), reserved: new Set() };
  const files: string[] = [];
  await walk(root, "", files);
  for (const rel of files) {
    const abs = path.join(root, rel);
    let st;
    try {
      st = await fs.stat(abs);
    } catch {
      continue; // deleted between walk and stat
    }
    const cached = prev?.get(rel);
    const fresh =
      cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size
        ? cached
        : undefined;

    if (RESERVED.has(basename(rel))) {
      const raw = fresh?.raw ?? (await fs.readFile(abs, "utf8"));
      next.set(rel, { mtimeMs: st.mtimeMs, size: st.size, raw });
      bundle.reserved.add(rel);
      if (rel === "index.md") bundle.rootIndex = raw;
      continue;
    }

    let concept = fresh?.concept;
    if (!concept) {
      const raw = await fs.readFile(abs, "utf8");
      const { data, body } = parseDoc(raw);
      concept = {
        path: rel,
        frontmatter: data as Frontmatter,
        body,
        links: extractLinks(body, rel),
      };
    }
    next.set(rel, { mtimeMs: st.mtimeMs, size: st.size, concept });
    bundle.concepts.set(rel, concept);
  }
  bundleCache.set(cacheKey, next);
  return bundle;
}
