import { promises as fs } from "node:fs";
import { loadBundle, type Bundle } from "./loader.js";

/**
 * A "Knowledge Mesh": the project bundle (`./.okf/`, read/write) plus an
 * optional global bundle (`~/.okf/`, READ-ONLY) shared across repos.
 *
 * The two bundles keep separate path spaces. Global concepts are addressed
 * with a `global://<path>` URI; project concepts use plain bundle-relative
 * paths. Scope is resolved at the tool boundary so each Bundle's internal
 * links/graph stay intact (no eager merge — see the Global tier decision in .okf/).
 */
export interface Mesh {
  project: Bundle;
  global?: Bundle;
}

export type Scope = "project" | "global" | "all";

export const GLOBAL_PREFIX = "global://";

/** Return the bundle-relative path inside a `global://…` URI, or null. */
export function parseGlobalUri(p: string): string | null {
  const m = /^global:\/\/(.+)$/i.exec(p.trim());
  return m ? m[1].replace(/^\//, "") : null;
}

/** Present an in-bundle path for display, prefixing global concepts. */
export function displayPath(scope: "project" | "global", path: string): string {
  return scope === "global" ? `${GLOBAL_PREFIX}${path}` : path;
}

export type ScopedTarget =
  | { scope: "project" | "global"; bundle: Bundle; path: string }
  | { error: string };

/**
 * Resolve a possibly-scoped path (`global://…` or plain) to a concrete
 * bundle + in-bundle path.
 */
export function resolveScopedPath(mesh: Mesh, p: string): ScopedTarget {
  const g = parseGlobalUri(p);
  if (g !== null) {
    if (!mesh.global) {
      return { error: "No global bundle is configured or loaded." };
    }
    return { scope: "global", bundle: mesh.global, path: g };
  }
  return { scope: "project", bundle: mesh.project, path: p.replace(/^\//, "") };
}

/** The bundles to operate over for a given scope (global only if loaded). */
export function bundlesForScope(
  mesh: Mesh,
  scope: Scope,
): { scope: "project" | "global"; bundle: Bundle }[] {
  const out: { scope: "project" | "global"; bundle: Bundle }[] = [];
  if (scope === "project" || scope === "all") {
    out.push({ scope: "project", bundle: mesh.project });
  }
  if ((scope === "global" || scope === "all") && mesh.global) {
    out.push({ scope: "global", bundle: mesh.global });
  }
  return out;
}

/**
 * Load the project bundle and, if a global root is given and non-empty, the
 * global bundle. A missing/empty global root degrades gracefully to
 * project-only (the mesh is optional).
 *
 * Pass `includeGlobal: false` to skip the global bundle entirely when the
 * caller's scope can't reach it (e.g. project-only browsing) — the global
 * store is shared across repos and can be large, so loading + parsing it only
 * to discard it is wasted work.
 */
export async function loadMesh(
  projectRoot: string,
  globalRoot?: string,
  includeGlobal = true,
): Promise<Mesh> {
  const project = await loadBundle(projectRoot);
  let global: Bundle | undefined;
  if (includeGlobal && globalRoot) {
    try {
      const st = await fs.stat(globalRoot);
      if (st.isDirectory()) {
        const g = await loadBundle(globalRoot);
        if (g.concepts.size > 0 || g.rootIndex) global = g;
      }
    } catch {
      // No global bundle on disk; project-only mesh.
    }
  }
  return { project, global };
}
