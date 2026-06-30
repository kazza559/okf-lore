# okf-lore — project knowledge

This repo builds `okf-lore`, an MCP serving layer for OKF knowledge bundles. A `.okf/` bundle holds
curated project knowledge as a concept graph, served via the `okf-lore` MCP server.

## Using the catalog (native — no slash commands)

- **Before** editing or explaining a documented module, API, DB, or decision — or starting a
  repeatable multi-step task (a proposal, a release/impact checklist, an onboarding flow): call
  `okf_search_concepts` (or `okf_get_index` first) to load the project's own context. If a `Playbook`
  concept matches the task, follow its steps instead of improvising. Don't assume structure from
  pre-training when a concept exists.
- **After** a durable change not derivable from code (an architecture decision + rationale, a new
  service/API/DB shape, a domain rule, a gotcha, or a repeatable procedure worth a `Playbook`): call
  `okf_write` (provenance required).
- The precise "when to use" rules live in each MCP tool's description — follow those.

Do not document ephemeral state or things already obvious in the code/git.
