export interface Frontmatter {
  type: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string[];
  timestamp?: string;
  /** When a URL `resource` was last confirmed accurate (drives stale-external). */
  last_verified?: string;
  /** Per-concept re-verification window (days) for a URL `resource`. */
  freshness_days?: number;
  status?: string;
  supersedes?: string;
  superseded_by?: string;
  provenance?: string | string[];
  /** Inherit a GLOBAL concept: a `global://…` URI only. Project→project
   *  relationships use plain markdown links, not `extends`. */
  extends?: string;
  [key: string]: unknown;
}

export interface Link {
  /** Raw href as written in the markdown. */
  target: string;
  /** Link text. */
  text: string;
  kind: "internal" | "external" | "global" | "unknown";
  /** Normalized bundle-relative path for internal links. */
  resolved?: string;
}

export interface Concept {
  /** Bundle-relative path, e.g. "decisions/use-okf-lore.md" (no leading slash). */
  path: string;
  frontmatter: Frontmatter;
  body: string;
  links: Link[];
}

export interface ValidationIssue {
  path: string;
  severity: "error" | "warning";
  message: string;
}
