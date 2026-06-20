import type { Bundle } from "../bundle/loader.js";

export function getOutgoing(bundle: Bundle, from: string): string[] {
  const c = bundle.concepts.get(from);
  if (!c) return [];
  const out: string[] = [];
  for (const l of c.links) {
    if (
      l.kind === "internal" &&
      l.resolved &&
      bundle.concepts.has(l.resolved)
    ) {
      out.push(l.resolved);
    }
  }
  return out;
}

export function getBacklinks(bundle: Bundle, target: string): string[] {
  const result: string[] = [];
  for (const c of bundle.concepts.values()) {
    if (c.path === target) continue;
    if (c.links.some((l) => l.kind === "internal" && l.resolved === target)) {
      result.push(c.path);
    }
  }
  return result;
}

export function getNeighbors(
  bundle: Bundle,
  start: string,
  depth: number,
): { path: string; distance: number }[] {
  const seen = new Map<string, number>([[start, 0]]);
  let frontier = [start];
  for (let d = 1; d <= depth; d++) {
    const next: string[] = [];
    for (const node of frontier) {
      const adj = new Set<string>([
        ...getOutgoing(bundle, node),
        ...getBacklinks(bundle, node),
      ]);
      for (const n of adj) {
        if (!seen.has(n)) {
          seen.set(n, d);
          next.push(n);
        }
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
  const out: { path: string; distance: number }[] = [];
  for (const [p, dist] of seen) {
    if (p !== start) out.push({ path: p, distance: dist });
  }
  return out.sort((a, b) => a.distance - b.distance);
}
