import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadBundle } from "./bundle/loader.js";
import { validateBundle } from "./validate/validator.js";
import {
  buildIndex,
  listConcepts,
  getConcept,
  searchConcepts,
  neighbors,
  backlinks,
} from "./tools/read.js";
import { writeConcept, type WriteArgs } from "./tools/write.js";
import { deprecateConcept, type DeprecateArgs } from "./tools/deprecate.js";
import { lintBundle } from "./lint/lint.js";

const BUNDLE_DIR = process.env.OKF_BUNDLE_DIR
  ? path.resolve(process.env.OKF_BUNDLE_DIR)
  : path.resolve(process.cwd(), ".okf");

function text(obj: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2),
      },
    ],
  };
}

export const server = new McpServer({ name: "okf-lore", version: "0.1.0" });

server.registerTool(
  "okf_get_index",
  {
    title: "Get bundle index (router)",
    description:
      "Return the OKF bundle index (map of concepts). Call this FIRST to see what project knowledge exists before searching or assuming structure. Cheap; does not load concept bodies.",
    inputSchema: {},
  },
  async () => text(buildIndex(await loadBundle(BUNDLE_DIR))),
);

server.registerTool(
  "okf_list_concepts",
  {
    title: "List concepts",
    description:
      "List concept documents, optionally filtered by `type` or `tag`. Use to browse the catalog.",
    inputSchema: {
      type: z.string().optional(),
      tag: z.string().optional(),
      limit: z.number().int().positive().optional(),
      offset: z.number().int().nonnegative().optional(),
    },
  },
  async (args) => text(listConcepts(await loadBundle(BUNDLE_DIR), args)),
);

server.registerTool(
  "okf_search_concepts",
  {
    title: "Search concepts",
    description:
      "Lexical search over project knowledge. Call before editing a module/API/DB/metric or making a decision, to check whether it is already documented. Returns ranked concepts with snippets; read full ones via okf_get_concept.",
    inputSchema: {
      query: z.string(),
      limit: z.number().int().positive().optional(),
    },
  },
  async (args) => text(searchConcepts(await loadBundle(BUNDLE_DIR), args)),
);

server.registerTool(
  "okf_get_concept",
  {
    title: "Get concept",
    description:
      "Read a single concept document (frontmatter, body, links, backlinks) by bundle-relative path.",
    inputSchema: {
      path: z.string(),
      includeBody: z.boolean().optional(),
      includeLinks: z.boolean().optional(),
      includeBacklinks: z.boolean().optional(),
    },
  },
  async (args) => text(getConcept(await loadBundle(BUNDLE_DIR), args)),
);

server.registerTool(
  "okf_get_neighbors",
  {
    title: "Get graph neighbors",
    description:
      "Traverse the concept graph from a node up to `depth` hops (max 3). OKF is a graph; use this to discover related concepts.",
    inputSchema: {
      path: z.string(),
      depth: z.number().int().positive().optional(),
    },
  },
  async (args) => text(neighbors(await loadBundle(BUNDLE_DIR), args)),
);

server.registerTool(
  "okf_get_backlinks",
  {
    title: "Get backlinks",
    description: "List concepts that link TO the given concept.",
    inputSchema: { path: z.string() },
  },
  async (args) => text(backlinks(await loadBundle(BUNDLE_DIR), args)),
);

server.registerTool(
  "okf_validate",
  {
    title: "Validate bundle (OKF v0.1 §9)",
    description:
      "Run deterministic conformance checks: every concept must have frontmatter with a non-empty `type`. Also reports broken internal links.",
    inputSchema: {},
  },
  async () => text(await validateBundle(await loadBundle(BUNDLE_DIR))),
);

server.registerTool(
  "okf_write",
  {
    title: "Write/update a concept",
    description:
      "Create or update an OKF concept. Use AFTER a durable change that is NOT derivable from code/git: an architecture decision (with rationale), a new service/API/DB structure, a domain rule, or a gotcha. `provenance` is REQUIRED (cite a source). Validation runs before writing; fix any returned errors and retry. Do NOT document ephemeral state or things already obvious in the code.",
    inputSchema: {
      path: z
        .string()
        .describe("bundle-relative path, e.g. decisions/use-redis.md"),
      type: z
        .string()
        .describe("concept type, e.g. 'Architecture Decision', 'Service'"),
      title: z.string().optional(),
      description: z.string().optional(),
      resource: z
        .string()
        .optional()
        .describe(
          "URI or repo path to the underlying asset (used later for staleness detection)",
        ),
      tags: z.array(z.string()).optional(),
      provenance: z
        .union([z.string(), z.array(z.string())])
        .describe("REQUIRED source: file:line, PR, URL, or decision"),
      body: z.string().describe("markdown body"),
      supersedes: z
        .string()
        .optional()
        .describe("path of a concept this replaces"),
    },
  },
  async (args) => text(await writeConcept(BUNDLE_DIR, args as WriteArgs)),
);

server.registerTool(
  "okf_deprecate",
  {
    title: "Deprecate (supersede) a concept",
    description:
      "Mark a concept as superseded WITHOUT deleting it (preserves history/provenance). Use when a decision is reversed or an asset is removed from the code. Optionally link the replacement via `supersededBy`. Always prefer this over deleting concept files.",
    inputSchema: {
      path: z
        .string()
        .describe("bundle-relative path of the concept to deprecate"),
      supersededBy: z
        .string()
        .optional()
        .describe("bundle-relative path of the replacement concept, if any"),
      reason: z.string().optional().describe("short reason for deprecation"),
    },
  },
  async (args) =>
    text(await deprecateConcept(BUNDLE_DIR, args as DeprecateArgs)),
);

server.registerTool(
  "okf_lint",
  {
    title: "Lint bundle (health check)",
    description:
      "Report a review queue: conformance errors, broken links, orphan concepts, and staleness (a concept's `resource` file changed in git after the concept's `timestamp`). Does not auto-fix; surfaces what a human/agent should review or update.",
    inputSchema: {},
  },
  async () => text(await lintBundle(await loadBundle(BUNDLE_DIR))),
);
