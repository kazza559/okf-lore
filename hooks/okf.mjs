// Shared .okf reader for the router/refresh hooks (session-start, post-tool-use).
//
// Both hooks need each concept's path + frontmatter. They used to hand-parse the
// YAML with a line-based regex that broke on block scalars (`>-`, `|`, folded
// descriptions) — so the router injected literal ">-" as a concept's description.
// gray-matter (already a dependency, used by the server) parses correctly, so we
// reuse it here and keep ONE copy of the walk + parse.
import { promises as fs } from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const RESERVED = new Set(["index.md", "log.md"]);

async function walkMd(dir, base, out) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) await walkMd(path.join(dir, e.name), rel, out);
    else if (e.isFile() && e.name.endsWith(".md") && !RESERVED.has(e.name))
      out.push(rel);
  }
}

/**
 * Return every concept under `okfDir` as `{ rel, fm }` (bundle-relative path +
 * parsed frontmatter), sorted by path. Robust to block scalars. Never throws.
 */
export async function collectConcepts(okfDir) {
  const files = [];
  await walkMd(okfDir, "", files);
  files.sort();
  const out = [];
  for (const rel of files) {
    let fm;
    try {
      fm = matter(await fs.readFile(path.join(okfDir, rel), "utf8")).data ?? {};
    } catch {
      fm = {};
    }
    out.push({ rel, fm });
  }
  return out;
}
