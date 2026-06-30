import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadBundle } from "./bundle/loader.js";
import { loadMesh, parseGlobalUri } from "./bundle/mesh.js";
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
import { proposeGlobal, type ProposeArgs } from "./tools/propose.js";
import { lintBundle } from "./lint/lint.js";

const BUNDLE_DIR = process.env.OKF_BUNDLE_DIR
  ? path.resolve(process.env.OKF_BUNDLE_DIR)
  : path.resolve(process.cwd(), ".okf");

// Global store (read-only, shared across repos). Default ~/.okf; degrades to
// project-only if absent. See the Global tier decision (.okf/decisions/global-tier.md).
const GLOBAL_DIR = process.env.OKF_GLOBAL_DIR
  ? path.resolve(process.env.OKF_GLOBAL_DIR)
  : path.join(os.homedir(), ".okf");

const scopeSchema = z
  .enum(["project", "global", "all"])
  .optional()
  .describe("project (default for browsing), global, or all");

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
      "Return the OKF bundle index (map of concepts). Call this FIRST to see what project knowledge exists before searching or assuming structure. Cheap; does not load concept bodies. Includes the read-only global catalog when one is configured.",
    inputSchema: { scope: scopeSchema },
  },
  async (args) => {
    const scope = args.scope ?? "all";
    return text(
      buildIndex(
        await loadMesh(BUNDLE_DIR, GLOBAL_DIR, scope !== "project"),
        scope,
      ),
    );
  },
);

server.registerTool(
  "okf_list_concepts",
  {
    title: "List concepts",
    description:
      "List concept documents, optionally filtered by `type` or `tag`. Use to browse the catalog. `scope` defaults to project.",
    inputSchema: {
      type: z.string().optional(),
      tag: z.string().optional(),
      limit: z.number().int().positive().optional(),
      offset: z.number().int().nonnegative().optional(),
      scope: scopeSchema,
    },
  },
  async (args) => {
    const scope = args.scope ?? "project";
    return text(
      listConcepts(
        await loadMesh(BUNDLE_DIR, GLOBAL_DIR, scope !== "project"),
        args,
      ),
    );
  },
);

server.registerTool(
  "okf_search_concepts",
  {
    title: "Search concepts",
    description:
      "Lexical search over project AND global knowledge. Call before editing a module/API/DB/metric or making a decision, to check whether it is already documented. ALSO call before starting a repeatable, multi-step task (writing a proposal, a release/impact checklist, an onboarding flow): look for a matching 'Playbook' concept and follow its steps instead of improvising. Returns ranked concepts with snippets (each tagged with its scope; global paths shown as global://…); read full ones via okf_get_concept. `scope` defaults to all.",
    inputSchema: {
      query: z.string(),
      limit: z.number().int().positive().optional(),
      scope: scopeSchema,
    },
  },
  async (args) => {
    const scope = args.scope ?? "all";
    return text(
      searchConcepts(
        await loadMesh(BUNDLE_DIR, GLOBAL_DIR, scope !== "project"),
        args,
      ),
    );
  },
);

server.registerTool(
  "okf_get_concept",
  {
    title: "Get concept",
    description:
      "Read a single concept document (frontmatter, body, links, backlinks) by path. Use a plain bundle-relative path for project concepts, or a global://… URI for the global store. If the concept `extends` a global concept, a lazy pointer (status + summary) is attached — fetch its full body only if needed.",
    inputSchema: {
      path: z
        .string()
        .describe("bundle-relative path, or global://… for the global store"),
      includeBody: z.boolean().optional(),
      includeLinks: z.boolean().optional(),
      includeBacklinks: z.boolean().optional(),
    },
  },
  async (args) =>
    text(getConcept(await loadMesh(BUNDLE_DIR, GLOBAL_DIR), args)),
);

server.registerTool(
  "okf_get_neighbors",
  {
    title: "Get graph neighbors",
    description:
      "Traverse the concept graph from a node up to `depth` hops (max 3). OKF is a graph; use this to discover related concepts. Accepts a project path or a global://… URI (traversal stays within that scope).",
    inputSchema: {
      path: z.string(),
      depth: z.number().int().positive().optional(),
    },
  },
  async (args) =>
    text(
      neighbors(
        await loadMesh(
          BUNDLE_DIR,
          GLOBAL_DIR,
          parseGlobalUri(args.path) !== null,
        ),
        args,
      ),
    ),
);

server.registerTool(
  "okf_get_backlinks",
  {
    title: "Get backlinks",
    description:
      "List concepts that link TO the given concept. Accepts a project path or a global://… URI.",
    inputSchema: { path: z.string() },
  },
  async (args) =>
    text(
      backlinks(
        await loadMesh(
          BUNDLE_DIR,
          GLOBAL_DIR,
          parseGlobalUri(args.path) !== null,
        ),
        args,
      ),
    ),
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
      "Create or update an OKF concept. Use AFTER a durable change that is NOT derivable from code/git: an architecture decision (with rationale), a new service/API/DB structure, a domain rule, a gotcha, or a repeatable multi-step procedure (use type 'Playbook' — the agent-executable 'how we do X'). `provenance` is REQUIRED (cite a source). Validation runs before writing; fix any returned errors and retry. The result may include `related` concepts — consider linking them so the graph stays connected. Do NOT document ephemeral state or things already obvious in the code.",
    inputSchema: {
      path: z
        .string()
        .describe("bundle-relative path, e.g. decisions/use-redis.md"),
      type: z
        .string()
        .describe(
          "concept type, e.g. 'Architecture Decision', 'Service', 'Playbook'",
        ),
      title: z.string().optional(),
      description: z.string().optional(),
      resource: z
        .string()
        .optional()
        .describe(
          "URI or repo path to the underlying asset (used later for staleness detection)",
        ),
      last_verified: z
        .string()
        .optional()
        .describe(
          "ISO date you last confirmed a URL `resource` is still accurate (drives stale-external lint)",
        ),
      freshness_days: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
          "re-verification window in days for a URL `resource` (default 90)",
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
      "Report a review queue: conformance errors, broken links, orphan concepts, staleness (a local `resource` file changed in git after the concept's `timestamp`, or a URL `resource` not re-verified within its freshness window → `stale-external`), and cross-store issues (a `global://` reference that no longer resolves or whose target was superseded). Does not auto-fix; surfaces what a human/agent should review or update.",
    inputSchema: {},
  },
  async () => {
    const mesh = await loadMesh(BUNDLE_DIR, GLOBAL_DIR);
    return text(await lintBundle(mesh.project, mesh.global));
  },
);

server.registerTool(
  "okf_propose_global",
  {
    title: "Propose a change to the global store",
    description:
      "The global store (global://…) is READ-ONLY from a project. Use this to suggest a change to a global concept: it writes a proposal artifact under proposals/ in THIS project's bundle for a human to review and merge into the global store. `provenance` is REQUIRED. Use okf_write (not this) for project-local knowledge.",
    inputSchema: {
      target: z
        .string()
        .describe(
          "global:// URI of the concept to change, e.g. global://security/oauth2.md",
        ),
      type: z
        .string()
        .optional()
        .describe(
          "proposed concept type (defaults to 'Global Change Proposal')",
        ),
      title: z.string().optional(),
      rationale: z.string().describe("why the global concept should change"),
      provenance: z
        .union([z.string(), z.array(z.string())])
        .describe("REQUIRED source: file:line, PR, URL, or decision"),
      body: z
        .string()
        .optional()
        .describe("optional extra detail / proposed text"),
    },
  },
  async (args) => text(await proposeGlobal(BUNDLE_DIR, args as ProposeArgs)),
);
