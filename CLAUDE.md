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
- **Enforcement note:** a PreToolUse *read gate* (hooks/pre-tool-use.mjs) denies the FIRST
  Edit/Write to a file documented by a concept's `resource` if you have not read the catalog this
  session. If your edit is denied with that reason, read the named concept(s) via
  `okf_get_concept`, then re-apply the edit — it will pass (the gate fires at most once per
  session).

Do not document ephemeral state or things already obvious in the code/git.

## Repo conventions

- `.claude/settings.json` (hooks + MCP enablement) and `.claude/commands/` are **committed** —
  shared agent config. Only `.claude/settings.local.json` (personal permissions, machine-local
  tweaks) stays out of git. Register new hooks in the committed file, not the local one.
- Hook trigger thresholds live in `hooks/lib.mjs` (weighted distinct sources; see constants) —
  change them there, not by editing individual hook scripts.
