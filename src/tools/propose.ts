import { parseGlobalUri } from "../bundle/mesh.js";
import { writeConcept, type WriteResult } from "./write.js";

export interface ProposeArgs {
  target: string;
  type?: string;
  title?: string;
  rationale: string;
  provenance: string | string[];
  body?: string;
}

/**
 * Map a global concept's in-bundle path to a proposal path that mirrors its
 * structure, so distinct targets never collide. Drops `.`/`..`/empty segments
 * (writeConcept's safeJoin would otherwise reject an escaping path) and keeps
 * the `.md` extension.
 */
function proposalRelPath(gp: string): string {
  const segments = gp
    .split("/")
    .filter((s) => s !== "" && s !== "." && s !== "..");
  let rel = segments.join("/") || "change.md";
  if (!rel.endsWith(".md")) rel += ".md";
  return `proposals/${rel}`;
}

/**
 * Contribution-back flow for the READ-ONLY global store (PLAN §5.3): instead
 * of writing global, emit a proposal artifact under `proposals/` in the
 * PROJECT bundle for a human to review and merge into the global store.
 */
export async function proposeGlobal(
  root: string,
  args: ProposeArgs,
): Promise<WriteResult> {
  const gp = parseGlobalUri(args.target);
  if (gp === null) {
    return {
      ok: false,
      issues: [
        {
          path: args.target,
          severity: "error",
          message:
            "`target` must be a global:// URI, e.g. global://security/oauth2.md",
        },
      ],
    };
  }

  const path = proposalRelPath(gp);
  const body =
    `**Proposed change to** \`${args.target}\`\n\n` +
    `## Rationale\n${args.rationale.trim()}\n` +
    (args.body ? `\n## Detail\n${args.body.trim()}\n` : "");

  return writeConcept(root, {
    path,
    type: args.type ?? "Global Change Proposal",
    title: args.title ?? `Propose: ${gp}`,
    description: `Proposed change to global concept ${gp} (awaiting human merge).`,
    tags: ["proposal", "global"],
    provenance: args.provenance,
    body,
  });
}
