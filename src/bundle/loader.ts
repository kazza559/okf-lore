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
  const bundle: Bundle = { root, concepts: new Map(), reserved: new Set() };
  const files: string[] = [];
  await walk(root, "", files);
  for (const rel of files) {
    const raw = await fs.readFile(path.join(root, rel), "utf8");
    if (RESERVED.has(basename(rel))) {
      bundle.reserved.add(rel);
      if (rel === "index.md") bundle.rootIndex = raw;
      continue;
    }
    const { data, body } = parseDoc(raw);
    bundle.concepts.set(rel, {
      path: rel,
      frontmatter: data as Frontmatter,
      body,
      links: extractLinks(body, rel),
    });
  }
  return bundle;
}
